import mongoose, { type Document, Schema } from 'mongoose';

export interface IVocabulary extends Document {
    word: string;
    translation: string;
    exampleSentence: string;
    difficulty: 'beginner' | 'intermediate' | 'advanced';
}

const VocabularySchema = new Schema<IVocabulary>({
    word: { type: String, required: true },
    translation: { type: String, required: true },
    exampleSentence: { type: String },
    difficulty: { type: String, enum: ['beginner', 'intermediate', 'advanced'], default: 'beginner' },
});

const Vocabulary = mongoose.model<IVocabulary>('Vocabulary', VocabularySchema);

export default Vocabulary;
