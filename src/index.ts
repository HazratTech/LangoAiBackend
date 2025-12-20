import express, { type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import connectDB from './config/db.js';

dotenv.config();

connectDB();

if (!process.env.GROK_API_KEY) {
    console.error("⚠️  WARNING: GROK_API_KEY is missing in server/.env. AI features will fail.");
}

// Sentry Imports
import * as Sentry from "@sentry/node";
import { nodeProfilingIntegration } from "@sentry/profiling-node";

// Initialize Sentry
Sentry.init({
    dsn: process.env.SENTRY_DSN || "",
    integrations: [nodeProfilingIntegration()],
    tracesSampleRate: 1.0,
    profilesSampleRate: 1.0,
});

const app = express();
// Note: Sentry v8+ handles request isolation automatically with global patching
// Request handlers are often not needed or use setupExpressErrorHandler
const PORT = process.env.PORT || 5001;

// Middleware
import { enforceOrigin } from './middleware/security.js';

const allowedOrigins = [
    'http://localhost:3000',
    'https://langos.top',
    'https://www.langos.top'
];

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);
        if (allowedOrigins.indexOf(origin) === -1) {
            const msg = 'The CORS policy for this site does not allow access from the specified Origin.';
            return callback(new Error(msg), false);
        }
        return callback(null, true);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));

// Enforce Origin Check (Blocks Postman/Curl spoofing if they send wrong origin)
app.use(enforceOrigin);

app.use(helmet());
app.use(morgan('dev'));
app.use(express.json());

// Routes
import chatRoutes from './routes/chat.js';
import lessonRoutes from './routes/lessons.js';
import userRoutes from './routes/user.js';
import paymentRoutes from './routes/payment.js';
import alphabetRoutes from './routes/alphabetRoutes.js';
import audioRoutes from './routes/audio.js';
import vocabularyRoutes from './routes/vocabulary.js';
import voiceRoutes from './routes/voice.js';

// ... middleware

// Middleware
import { apiLimiter, sensitiveLimiter, authLimiter } from './middleware/rateLimiter.js';

app.set('trust proxy', 1); // Trust first key in x-forwarded-for header (Needed for Docker/Nginx/Hetzner)

app.use('/api/chat', sensitiveLimiter, chatRoutes); // Protect AI Cost
app.use('/api/payment', sensitiveLimiter, paymentRoutes); // Protect Payment APIs
app.use('/api/user', authLimiter, userRoutes); // Protect Auth/Profile
app.use('/api/lessons', apiLimiter, lessonRoutes);
app.use('/api/alphabet', apiLimiter, alphabetRoutes);
app.use('/api/audio', apiLimiter, audioRoutes);
app.use('/api/vocabulary', apiLimiter, vocabularyRoutes);
app.use('/api/voice', apiLimiter, voiceRoutes);

app.get('/', (req: Request, res: Response) => {
    res.send('AI Language Learning Platform API');
});

app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

app.get("/debug-sentry", function mainHandler(req, res) {
    throw new Error("My first Sentry error!");
});

// Manual Sentry Error Handler (Works for v8+)
app.use((err: any, req: Request, res: Response, next: import('express').NextFunction) => {
    Sentry.captureException(err);
    next(err);
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log("🛑 SERVER VERSION: VOICE SECURITY BYPASS ACTIVE 🛑");
});
