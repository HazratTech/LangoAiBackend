import mongoose, { type Document, Schema } from 'mongoose';

interface IMessage {
    role: 'user' | 'assistant';
    content: string;
    timestamp: Date;
}

export interface IConversation extends Document {
    userId: string;
    language: string; // New field
    messages: IMessage[];
    createdAt: Date;
    updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
    {
        userId: { type: String, required: true }, // Removed unique: true
        language: { type: String, required: true, default: 'Spanish' }, // New field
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

// Compound unique index to prevent duplicate chats for the same language
ConversationSchema.index({ userId: 1, language: 1 }, { unique: true });

const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);

export default Conversation;
