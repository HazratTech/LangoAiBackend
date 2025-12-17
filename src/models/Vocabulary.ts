import mongoose, { type Document, Schema } from 'mongoose';

export interface IVocabulary extends Document {
    word: string;
    translation: string;
    language: string; // Added Language
    exampleSentence: string;
    difficulty: 'beginner' | 'intermediate' | 'advanced';
}

const VocabularySchema = new Schema<IVocabulary>({
    word: { type: String, required: true },
    translation: { type: String, required: true },
    language: { type: String, required: true }, // Added Language
    exampleSentence: { type: String },
    difficulty: { type: String, enum: ['beginner', 'intermediate', 'advanced'], default: 'beginner' },
});

// Prevent Duplicates per language
VocabularySchema.index({ word: 1, language: 1 }, { unique: true });

const Vocabulary = mongoose.model<IVocabulary>('Vocabulary', VocabularySchema);

export default Vocabulary;
