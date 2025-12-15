import mongoose from 'mongoose';

const AlphabetListSchema = new mongoose.Schema({
    language: { type: String, required: true }, // Target Language
    nativeLang: { type: String, required: true }, // User's Native Language (for localized phonetics)
    items: [{
        char: String,
        type: { type: String },
        sound: String
    }],
    createdAt: { type: Date, default: Date.now }
});

// Compound index to ensure uniqueness per pair
AlphabetListSchema.index({ language: 1, nativeLang: 1 }, { unique: true });

export const AlphabetList = mongoose.model('AlphabetList', AlphabetListSchema);
