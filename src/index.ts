/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import express, { type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import connectDB from './config/db.js';
import { apiReference } from '@scalar/express-api-reference';
import swaggerOutput from './docs/swagger_output.json' with { type: "json" };

dotenv.config();

connectDB();

if (!process.env.OPENAI_API_KEY) {
    console.error("⚠️  WARNING: OPENAI_API_KEY is missing in server/.env. AI features will fail.");
}

// Sentry Imports
import * as Sentry from "@sentry/node";

// Safe Profiling Integration (Prevents crash on unsupported Node binaries)
let profilingIntegrations: any[] = [];
try {
    // @ts-ignore
    const profilingModule = require("@sentry/profiling-node");
    if (profilingModule?.nodeProfilingIntegration) {
        profilingIntegrations = [profilingModule.nodeProfilingIntegration()];
    }
} catch (e) {
    console.warn("⚠️ Sentry Profiling native addon unavailable for this Node environment. Tracing remains active.");
}

// Initialize Sentry
Sentry.init({
    dsn: process.env.SENTRY_DSN || "",
    integrations: profilingIntegrations,
    tracesSampleRate: 1.0,
    profilesSampleRate: 1.0,
    beforeSend(event, hint) {
        const error: any = hint.originalException;
        // Ignore client-side JSON syntax errors caused by bots/scanners sending malformed bodies
        if (error instanceof SyntaxError && (error as any).status === 400 && 'body' in error) {
            return null;
        }
        return event;
    }
});

const app = express();
// Note: Sentry v8+ handles request isolation automatically with global patching
// Request handlers are often not needed or use setupExpressErrorHandler
const PORT = process.env.PORT || 5001;

// Middleware
import { enforceOrigin } from './middleware/security.js';
import { requireAuth } from './middleware/auth.js';

const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);

const envUrls = [process.env.APP_URL, process.env.CLIENT_URL, process.env.API_URL]
    .filter((u): u is string => Boolean(u))
    .map((u) => u.trim().replace(/\/$/, ''));

const allowedOrigins = Array.from(
    new Set([
        'http://localhost:3000',
        ...configuredOrigins,
        ...envUrls,
    ])
);

const allowedOriginDomain = (process.env.ALLOWED_ORIGIN_DOMAIN || '').trim().replace(/^\.+/, '');
const allowedDomainRegex = allowedOriginDomain
    ? new RegExp(`^https?:\\/\\/([a-zA-Z0-9-]+\\.)?${allowedOriginDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
    : null;

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);

        const normalizedOrigin = origin.replace(/\/$/, '');

        // Check against configured origins list
        if (allowedOrigins.includes(normalizedOrigin)) {
            return callback(null, true);
        }

        // Allow configured subdomains (if ALLOWED_ORIGIN_DOMAIN is set)
        if (allowedDomainRegex && allowedDomainRegex.test(normalizedOrigin)) {
            return callback(null, true);
        }

        console.error(`❌ CORS Blocked Origin: ${origin}`); // Log it for debugging
        const msg = 'The CORS policy for this site does not allow access from the specified Origin.';
        return callback(new Error(msg), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));

// Enforce Origin Check (Blocks Postman/Curl spoofing if they send wrong origin)
app.use(enforceOrigin);

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            ...helmet.contentSecurityPolicy.getDefaultDirectives(),
            "script-src": ["'self'", "'unsafe-inline'", "cdn.redoc.ly", "unpkg.com", "cdn.jsdelivr.net", "fastly.jsdelivr.net"],
            "img-src": ["'self'", "data:", "cdn.redoc.ly", "fastly.jsdelivr.net"],
            "style-src": ["'self'", "'unsafe-inline'", "fonts.googleapis.com", "cdn.jsdelivr.net", "fastly.jsdelivr.net"]
        }
    }
}));
app.use(morgan('dev'));
app.use(express.json());
app.use((_req, res, next) => {
    res.setHeader('X-Copyright', 'Copyright (c) 2025-2026 Hazrat Ummar Shaikh');
    res.setHeader('X-License', 'LicenseRef-Langos-Attribution-NonCommercial-1.0');
    next();
});


// Routes
import lessonRoutes from './routes/lessons.js';
import chatRoutes from './routes/chat.js';
import paymentRoutes from './routes/payment.js';
import webhookRoutes from './routes/webhooks.js';
import userRoutes from './routes/user.js';
import adminRoutes from './routes/admin.js';
import promoRoutes from './routes/promo.js';
import vocabularyRoutes from './routes/vocabulary.js';
import analyticsRoutes from './routes/analytics.js';
import syllabusRoutes from './routes/syllabus.js';
import alphabetRoutes from './routes/alphabet.js';
import audioRoutes from './routes/audio.js';
import voiceRoutes from './routes/voice.js';

// ... middleware

// Middleware
import { apiLimiter, sensitiveLimiter, authLimiter } from './middleware/rateLimiter.js';

app.set('trust proxy', 1); // Trust first key in x-forwarded-for header (Needed for Docker/Nginx/Hetzner)

app.use('/api/chat', sensitiveLimiter, chatRoutes); // Protect AI Cost
app.use('/api/payment', sensitiveLimiter, paymentRoutes); // Protect Payment APIs
app.use('/api/webhook', webhookRoutes); // Webhook routes usually don't need rate limiting
app.use('/api/user', apiLimiter, userRoutes); // CHANGED: authLimiter (10/hr) -> apiLimiter (100/15min)
app.use('/api/lessons', apiLimiter, lessonRoutes);
app.use('/api/syllabus', requireAuth, syllabusRoutes);
app.use('/api/alphabet', apiLimiter, alphabetRoutes);
app.use('/api/audio', apiLimiter, audioRoutes);
app.use('/api/vocabulary', apiLimiter, vocabularyRoutes);
app.use('/api/voice', apiLimiter, voiceRoutes);

// Documentation

// 1. Serve the OpenAPI Spec (JSON)
app.get('/api/docs/json', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerOutput);
});

// 2. Serve the Scalar API Reference (Modern UI)

app.use('/api/docs', apiReference({
    spec: {
        content: swaggerOutput,
    },
    theme: 'purple',
    darkMode: true,
    layout: 'modern',
    hideDownloadButton: true,
} as any));

app.get('/', (req: Request, res: Response) => {
    res.send('AI Language Learning Platform API');
});

app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

app.get("/debug-sentry", function mainHandler(req, res) {
    throw new Error("My first Sentry error!");
});

// 404 Handler for undefined routes
app.use((req: Request, res: Response) => {
    res.status(404).json({ error: 'Route not found' });
});

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: import('express').NextFunction) => {
    // 1. Handle malformed JSON sent by clients/scanners (SyntaxError from body-parser)
    if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
        return res.status(400).json({ error: 'Invalid JSON payload' });
    }

    // 2. Only report 5xx internal server errors to Sentry
    const statusCode = err.status || err.statusCode || 500;
    if (statusCode >= 500) {
        Sentry.captureException(err);
    }

    if (res.headersSent) {
        return next(err);
    }

    res.status(statusCode).json({
        error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message
    });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
