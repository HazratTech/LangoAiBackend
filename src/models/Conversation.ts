import mongoose, { type Document, Schema } from 'mongoose';

interface IMessage {
    role: 'user' | 'assistant';
    content: string;
    timestamp: Date;
}

export interface IConversation extends Document {
    userId: string;
    language: string;
    nativeLanguage?: string; // New field
    messages: IMessage[];
    createdAt: Date;
    updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
    {
        userId: { type: String, required: true },
        language: { type: String, required: true, default: 'Spanish' },
        nativeLanguage: { type: String, default: 'English' }, // Default for migration
        messages: [
            {
                role: { type: String, enum: ['user', 'assistant'], required: true },
                content: { type: String, required: true },
                timestamp: { type: Date, default: Date.now },
            },
        ],
    },
    {
        timestamps: true,
    }
);

// Compound unique index to prevent duplicate chats for the same language pair
ConversationSchema.index({ userId: 1, language: 1, nativeLanguage: 1 }, { unique: true });

const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);

export default Conversation;
