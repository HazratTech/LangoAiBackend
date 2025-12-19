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

const app = express();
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

app.use('/api/chat', chatRoutes);
app.use('/api/lessons', lessonRoutes);
app.use('/api/user', userRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/alphabet', alphabetRoutes);
app.use('/api/audio', audioRoutes);
app.use('/api/vocabulary', vocabularyRoutes);
app.use('/api/voice', voiceRoutes);

app.get('/', (req: Request, res: Response) => {
    res.send('AI Language Learning Platform API');
});

app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log("🛑 SERVER VERSION: VOICE SECURITY BYPASS ACTIVE 🛑");
});
