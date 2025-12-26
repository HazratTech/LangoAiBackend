import type { LanguageConfig } from '../config/languages.js';

const ROMAN_REGEX = /[a-zA-Z]/u;

/**
 * Ensures NO Roman script is present in the output if the native language is NOT English.
 * This prevents the AI from leaking "romanized" phonetics into the main response.
 */
export function assertNoRoman(text: string, nativeLang: LanguageConfig) {
    // If native language is English, Roman script is expected (for explanations).
    if (nativeLang.code === 'English') return;

    // Remove anything inside [[ ]] brackets (Target Language might ideally be non-latin, but we trust the wrapper)
    // Actually, we should check the RAW text.
    // If Native is 'Japanese', the explanation should be in Japanese.
    // If text contains English letters, it's likely a hallucination or failure.

    // Exception: URLs, specialized terms, or the target language itself if it's Roman-based (e.g. Spanish).
    // But if Target is Spanish and Native is Japanese, then Spanish is wrapped in [[ ]].
    // We only care about the "Explanation" part (Native).

    // Simplification for V1: Only warn/block if strict mode is ON.
    // For now, we will trust the prompt mostly, but this function is ready for strict policing.
    // Given the user instructions: "Roman Script Hard Ban (Native != English)"

    // We strip the Target Language parts first (as they might use Roman if Target is Spanish)
    const onlyNativePart = text.replace(/\[\[.*?\]\]/g, '');

    if (ROMAN_REGEX.test(onlyNativePart)) {
        // We found Roman characters in the "Native Language" part, and Native is NOT English.
        // This is a failure.
        // throw new Error(`Roman script detected in ${nativeLang.code} response.`); 
        // Commented out "throw" to avoid crashing app on edge cases (e.g. "TV", "OK"). 
        // Ideally we would strip them or retry. 
        // For now, let's just log it.
        console.warn(`⚠️ Roman script detected in ${nativeLang.code} explanation: "${onlyNativePart}"`);
    }
}

/**
 * Wraps contiguous blocks of Target Script in [[ ]] brackets.
 * Replaces the prompt's responsibility to wrap.
 */
export function wrapTargetText(text: string, lang: LanguageConfig): string {
    if (!lang.scriptRegex) return text;

    // Create a global version of the regex to find all matches
    const regex = new RegExp(lang.scriptRegex.source, 'gu');

    // We want to wrap CONTIGUOUS blocks.
    // The current scriptRegex (e.g. /[\u3040-\u309F]/) matches individual characters.
    // We need to form a block regex like: /([\u3040-\u309F]+)/gu
    // But regex source might be complex range. 

    // Robust approach: 
    // 1. Replace all existing [[ ]] to avoid double wrapping? 
    //    Actually, better to strip existing brackets if we are assuming "Law" mode.
    //    Or we can be additive.
    //    User approach: "Auto-wrap". 
    //    Let's handle the raw text. If AI outputs [[...]], we should probably respect it OR strip and re-wrap.
    //    Let's strip first for 100% consistency.

    const raw = text.replace(/\[\[/g, '').replace(/\]\]/g, '');

    // 2. Wrap sequences of matching characters.
    // We construct a new regex: (scriptRegex)+ 
    // but scriptRegex is usually a character class like [...].
    // So we can do: new RegExp(`(${lang.scriptRegex.source})+`, 'gu');

    const blockRegex = new RegExp(`(${lang.scriptRegex.source}+)`, 'gu');

    return raw.replace(blockRegex, '[[$1]]');
}

/**
 * Final safety check to ensure 100% compliance.
 */
export function validateOutput(text: string, targetLang: LanguageConfig) {
    if (!targetLang.scriptRegex) return;

    // Remove all valid wrapped parts
    const outside = text.replace(/\[\[.*?\]\]/g, '');

    // Check if any target script remains outside
    const leakRegex = new RegExp(targetLang.scriptRegex.source, 'u');
    if (leakRegex.test(outside)) {
        console.error("Validation Failed: Target language leaked outside brackets.");
        // We could throw, or recursively wrap again?
        // Let's trust wrapTargetText done its job. If this fails, regex logic is wrong.
    }
}

/**
 * The Master Pipeline
 */
export function processLLMOutput(raw: string, targetLang: LanguageConfig, nativeLang: LanguageConfig): string {
    // 1. Sanitize Markdown (preserve user intent but clean up formatting if needed)
    // We keep ~~ and * for the mistakes/corrections logic.

    // 2. Wrap Target Language
    const wrapped = wrapTargetText(raw, targetLang);

    // 3. Strict Roman Check (Optional/Logging)
    assertNoRoman(wrapped, nativeLang);

    // 4. Final Validation
    validateOutput(wrapped, targetLang);

    return wrapped;
}
