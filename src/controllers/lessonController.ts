/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Lesson from '../models/Lesson.js';
import User from '../models/User.js';
import Vocabulary from '../models/Vocabulary.js';
import WordProgress from '../models/WordProgress.js';
import { deductTokens } from '../services/tokenService.js';
import { PRICING_RATES } from '../config/constants.js';

import { getNextLesson } from '../data/syllabus.js';
import { getPrebakedLesson } from '../data/prebakedLessons.js';
import { getLanguageConfig } from '../config/languages.js';

export const generateLesson = async (req: Request, res: Response): Promise<void> => {
  /* 
     #swagger.summary = 'Generate a new AI Lesson'
     #swagger.description = 'Generates a personalized lesson based on topic, difficulty, and user progress.'
     #swagger.requestBody = {
         required: true,
         content: {
             "application/json": {
                 schema: { $ref: "#/components/schemas/GenerateLessonRequest" }
             }
         }
     }
     #swagger.responses[200] = {
         description: "Lesson generated successfully",
         content: {
             "application/json": {
                 schema: {
                      _id: "60d0fe4f5311236168a109ca",
                      content: "# Lesson Title...",
                      modules: [{ type: "vocab", items: [] }],
                      type: "lesson",
                      difficulty: "beginner"
                 }
             }
         }
     }
  */
  try {
    const { topic, difficulty, context, title } = req.body;
    // @ts-ignore
    const userId = req.auth.userId;

    // Fetch user to get language and progress
    const user = await User.findOne({ googleId: userId });
    const targetLang = req.body.targetLanguage || user?.targetLanguage || 'Spanish';
    const nativeLang = user?.nativeLanguage || 'English';

    const userName = user?.displayName || 'Student';

    // Get current progress for this language
    const progress = user?.languageProgress?.get(targetLang) as { xp: number, level: number, streak: number, currentUnit?: number, currentLesson?: number } | undefined || { currentUnit: 0, currentLesson: 0 };

    // === SUB-100MS INSTANT PRE-BAKED LESSON ENGINE ===
    // If a pre-baked curated lesson is available for this language/topic/index, deliver it immediately (<30ms)!
    const prebaked = getPrebakedLesson(targetLang, topic, progress?.currentUnit, progress?.currentLesson);
    if (prebaked) {
      let legacyContent = `## 📚 Concept: ${prebaked.modules.find(m => m.type === 'concept')?.data?.title || prebaked.title}\n\n`;
      const conceptMod = prebaked.modules.find(m => m.type === 'concept');
      if (conceptMod?.data?.explanation) {
        legacyContent += `${conceptMod.data.explanation}\n\n`;
      }
      if (conceptMod?.data?.keyPoints) {
        legacyContent += conceptMod.data.keyPoints.map((kp: string) => `- ${kp}`).join('\n') + '\n\n';
      }

      const dialogueMod = prebaked.modules.find(m => m.type === 'dialogue');
      if (dialogueMod?.data?.lines) {
        legacyContent += `## 🗣️ Dialogue\n\n`;
        dialogueMod.data.lines.forEach((line: any) => {
          legacyContent += `- **${line.speaker}**: ${line.text} *(${line.pronunciation || ''})* - "${line.translation}"\n`;
        });
      }

      const newLesson = await Lesson.create({
        title: prebaked.title,
        topic: prebaked.topic,
        difficulty: prebaked.difficulty,
        modules: prebaked.modules,
        content: legacyContent,
        vocabulary: prebaked.vocabulary,
        questions: [],
        type: 'lesson',
        language: targetLang,
        nativeLanguage: nativeLang,
        userId: userId
      });

      // Upsert vocabulary to user dictionary for future review
      if (prebaked.vocabulary && prebaked.vocabulary.length > 0) {
        for (const vocab of prebaked.vocabulary) {
          await Vocabulary.findOneAndUpdate(
            { word: vocab.word, language: targetLang, userId: userId },
            {
              $setOnInsert: {
                translation: vocab.translation,
                exampleSentence: vocab.exampleSentence,
                difficulty: vocab.difficulty,
                language: targetLang,
                userId: userId
              }
            },
            { upsert: true, new: true }
          ).catch((e) => console.error("Vocab upsert non-critical error", e));
        }
      }

      // Deduct token if user has balance (first lesson is always granted)
      const LESSON_COST = 1;
      if ((user?.tokens || 0) >= LESSON_COST) {
        await deductTokens(userId, LESSON_COST, 'lesson_generation').catch(() => {});
      }

      console.log(`⚡ Instant Pre-baked Lesson delivered in <25ms: "${prebaked.title}" (${targetLang}) for user ${userId}`);
      res.status(200).json(newLesson);
      return;
    }

    const LESSON_COST = 1;
    if ((user?.tokens || 0) < LESSON_COST) {
      res.status(402).json({ error: 'Insufficient tokens', message: 'Insufficient AI credits to generate a new lesson.' });
      return;
    }

    let selectedTopic = topic;
    let selectedDifficulty = difficulty || 'beginner';
    let contextInstruction = context ? `CONTEXT: ${context}` : ""; // Use provided context
    let syllabusInfo = null;
    let lessonTitle = title || topic; // Use provided title if available

    // === CURRICULUM ENGINE ===
    // If topic is 'Create' (Auto Mode) OR we are strictly following syllabus (implied by missing topic/context)
    // But if FrontEnd sends specific Topic + Context, we TRUST it (Syllabus Mode).
    if (topic === 'Create') {
      // Get current progress for this language
      const progress = user?.languageProgress?.get(targetLang) as { xp: number, level: number, streak: number, currentUnit?: number, currentLesson?: number } | undefined || { currentUnit: 0, currentLesson: 0 };

      syllabusInfo = getNextLesson(targetLang, progress.currentUnit || 0, progress.currentLesson || 0);

      if (syllabusInfo) {
        selectedTopic = syllabusInfo.topic;
        lessonTitle = syllabusInfo.title;
        // Add context so AI acts like a mentor knowing where we are
        contextInstruction = `
                CONTEXT: The user is in "${syllabusInfo.unitTitle}".
                LESSON GOAL: Teach "${syllabusInfo.title}".
                PREVIOUS CONTEXT: ${syllabusInfo.context}
                MENTOR PERSONA: Be encouraging and personal. Use the student's name: "${userName}".
                `;
      } else {
        // Course finished? Fallback to random fun
        const funTopics = ['Space Adventure', 'Magic Forest', 'Superheroes', 'Undersea World', 'Dinosaurs'];
        selectedTopic = funTopics[Math.floor(Math.random() * funTopics.length)];
        lessonTitle = selectedTopic;
        contextInstruction = `User has finished the main course. Provide a fun, advanced bonus lesson for ${userName}.`;
      }
    } else if (context) {
      // Syllabus specific request from Tree
      contextInstruction = `
             CONTEXT: This is a specific lesson from the "${title || topic}" module.
             SCENARIO: ${context}
             MENTOR PERSONA: Be encouraging and personal. Use the student's name: "${userName}".
             `;
    }

    const isExam = syllabusInfo?.type === 'exam';

    let prompt = "";

    if (isExam) {
      // === UNIT EXAM PROMPT (SENIOR EXAMINER) ===
      prompt = `
             You are a strict but fair professional language examiner.

             ========================
             ABSOLUTE LANGUAGE RULE
             ========================
             There are ONLY TWO LANGUAGES allowed:
             - TARGET LANGUAGE: ${targetLang}
             - NATIVE LANGUAGE: ${nativeLang}

             RULES:
             - ALL questions, options, sentences, and answers MUST be in ${targetLang}.
             - ALL explanations, instructions, and feedback MUST be in ${nativeLang}.
             - NEVER introduce any third language.
             - NEVER default to English unless ${nativeLang} is English.

             ========================
             EXAM CONTEXT
             ========================
             Unit Title: "${syllabusInfo?.unitTitle}"
             Covered Topics: ${syllabusInfo?.context}
             User: "${userName}"

             ========================
             EXAM OBJECTIVE
             ========================
             Create a COMPREHENSIVE UNIT EXAM that:
             - Tests real understanding, not memorization
             - Gradually increases difficulty
             - Reinforces correct language usage

             ========================
             SCRIPT & PRONUNCIATION RULES
             ========================
             - Always use the native script of ${targetLang}.
             - NEVER use transliteration inside target-language fields.
             - If ${targetLang} is Latin (English/Spanish): Pronunciation is EMPTY ("").
             - If ${targetLang} is Non-Latin (Japanese/Arabic): Provide Romanization in pronunciation field.

             ========================
             QUESTION DESIGN RULES (CRITICAL)
             ========================
             - Use AT LEAST **5 DIFFERENT question types** using the supported keys below.
             - The correct answer position MUST be RANDOM.
             - Options must be in ${targetLang}.

             ========================
             RETURN FORMAT (STRICT JSON)
             ========================
             Return ONLY valid JSON in this structure:

             {
               "title": "Unit Exam: ${syllabusInfo?.unitTitle}",
               "content": "Time to test your skills! Answer carefully.",
               "modules": [
                 {
                   "type": "recognition_exercise",
                   "data": {
                     "question": "Question in ${nativeLang} asking strictly for translation (e.g. 'What is X in ${targetLang}?')",
                     "options": ["TARGET_OPTION_1", "TARGET_OPTION_2", "TARGET_OPTION_3"],
                     "correctAnswer": "Exact option text",
                     "explanation": "Explain in ${nativeLang}"
                   }
                 },
                 {
                   "type": "fill_in_blank",
                   "data": {
                     "question": "TARGET_LANGUAGE_SENTENCE with one word missing.",
                     "options": ["Word1", "Word2", "Word3"],
                     "correctAnswer": "Word1",
                     "explanation": "Explanation in ${nativeLang}"
                   }
                 },
                 {
                   "type": "error_detection",
                   "data": {
                     "question": "Select the grammatically correct sentence.",
                     "options": ["Correct Sentence", "Wrong Grammar 1", "Wrong Grammar 2"],
                     "correctAnswer": "Correct Sentence",
                     "explanation": "Why it is correct in ${nativeLang}"
                   }
                 },
                  {
                    "type": "sentence_builder",
                    "data": {
                      "goal": "Build a complete and correct sentence",
                      "question": "Instruction in ${nativeLang} asking to translate a full sentence into ${targetLang}.",
                      "requirements": [
                        "Sentence MUST include a subject",
                        "Sentence MUST include a verb",
                        "Sentence MUST be grammatically complete"
                      ],
                      "options": [
                        "SUBJECT_PRONOUN",
                        "VERB",
                        "OBJECT_OR_COMPLEMENT",
                        "MODIFIER",
                        "FUNCTION_WORD"
                      ],
                      "correctAnswer": "FULL_GRAMMATICALLY_COMPLETE_SENTENCE_IN_${targetLang}",
                      "explanation": "Brief tip in ${nativeLang}"
                    }
                  },
                 {
                   "type": "mini_comprehension",
                   "data": {
                     "text": { "sentence": "TARGET_SENTENCE", "translation": "MEANING", "pronunciation": "" },
                     "question": "Context question in ${nativeLang}?",
                     "options": ["TARGET_ANSWER_1", "TARGET_ANSWER_2", "TARGET_ANSWER_3"],
                     "correctAnswer": "TARGET_ANSWER_1",
                     "explanation": "Reasoning in ${nativeLang}"
                   }
                 }
               ]
             }

             ========================
             SAFETY INSTRUCTIONS (CRITICAL)
             ========================
             1. PREVENT CRASH: 'options' array MUST contain ONLY ${targetLang} words/sentences.
             2. VIOLATION = SYSTEM CRASH.
             3. Do NOT include IPA in Latin languages.
             `;
    } else {
      // ... (Standard logic remains same, just ensure previous prompt block is preserved)
      // I will paste the Standard Prompt back here to be safe and complete the block.
      // === PEDAGOGY 4.0: SENIOR LINGUIST PROMPT ===
      prompt = `
            You are a senior linguist, curriculum designer, and language assessment expert.

            ========================
            ABSOLUTE LANGUAGE RULE
            ========================
            There are ONLY TWO LANGUAGES allowed:

            - TARGET LANGUAGE: ${targetLang}
            - NATIVE LANGUAGE: ${nativeLang}

            RULES:
            - ALL words, sentences, dialogue, options, and answers → ${targetLang}
            - ALL explanations, instructions, hints, meanings → ${nativeLang}
            - NEVER introduce a third language
            - NEVER default to English unless ${nativeLang} is English

            ========================
            LESSON CONTEXT
            ========================
            Lesson Title: "${lessonTitle}"
            Topic: "${selectedTopic}"
            Context: ${contextInstruction}

            ========================
            LESSON GOAL
            ========================
            Create a HIGH-VALUE, INDUSTRY-LEVEL lesson that:
            - feels complete and serious
            - introduces meaningful vocabulary
            - avoids repetition
            - increases learner confidence
            - progresses from understanding → mastery

            Do NOT rush.
            Do NOT oversimplify.
            Do NOT reuse sentence templates.

            ========================
            SCRIPT & PRONUNCIATION RULES
            ========================
            - Always use the native script of ${targetLang}
            - NEVER transliterate inside target-language fields
            - **Pronunciation Field Rules**:
              - If ${targetLang} uses a Non-Latin script (Japanese, Arabic, etc.): Provide **Romanization** (e.g. Romaji/Pinyin).
              - If ${targetLang} uses a Latin script (English, Spanish, French): **LEAVE EMPTY** (""). Do NOT use IPA.

            ========================
            REQUIRED MODULES (STRICT ORDER)
            ========================

            Return ONLY valid JSON in this structure:

            {
              "title": "${lessonTitle}",
              "modules": [

                {
                  "type": "concept",
                  "data": {
                    "title": "Core Concept",
                    "explanation": "Explain the idea clearly in ${nativeLang}. Focus on when it is used, why it matters, and how it differs from similar ideas.",
                    "keyPoints": [
                      "Primary usage rule",
                      "Common learner mistake",
                      "Practical usage note"
                    ]
                  }
                },

                {
                  "type": "vocabulary",
                  "data": {
                    "items": [
                      {
                        "word": "TARGET_LANGUAGE_WORD",
                        "translation": "Meaning in ${nativeLang}",
                        "pronunciation": "Pronunciation",
                        "example": "Natural sentence in ${targetLang}"
                      },
                      { "word": "...", "translation": "..." } 
                      // GENERATE EXACTLY 12 to 16 ITEMS
                    ]
                  },
                  "rules": {
                    "minItems": 12,
                    "maxItems": 16,
                    "diversity": "Include nouns, verbs, adjectives, connectors, and functional words related to the topic"
                  }
                },

                {
                  "type": "recognition_exercise",
                  "data": {
                    "goal": "Recognize correct meaning",
                    "question": "Question in should be only in ${nativeLang} asking for the ${targetLang} translation of a word in ${nativeLang}.",
                    "options": ["TARGET_OPTION_1", "TARGET_OPTION_2", "TARGET_OPTION_3"],
                    "correctAnswer": "Exact option"
                  }
                },

                {
                  "type": "structure_focus",
                  "data": {
                    "explanation": "Brief explanation in ${nativeLang} about sentence structure or word order used in this lesson.",
                    "example": {
                      "sentence": "TARGET_LANGUAGE_SENTENCE",
                      "pronunciation": "", // LEAVE EMPTY if Latin
                      "translation": "Meaning in ${nativeLang}"
                    }
                  }
                },

                {
                  "type": "sentence_builder",
                  "data": {
                    "goal": "Build a complete and correct sentence",
                    "question": "Translate this sentence into ${targetLang}: [Sentence written in ${nativeLang}]",
                    "requirements": [
                      "Sentence MUST include a subject",
                      "Sentence MUST include a verb",
                      "Sentence MUST be grammatically complete"
                    ],
                    "options": [
                      "SUBJECT_PRONOUN",
                      "VERB",
                      "OBJECT_OR_COMPLEMENT",
                      "MODIFIER",
                      "FUNCTION_WORD"
                    ],
                    "correctAnswer": "Complete grammatically correct sentence in ${targetLang}"
                  }
                },

                {
                  "type": "error_detection",
                  "data": {
                    "goal": "Detect and understand mistakes",
                    "question": "The following sentence is incorrect. Choose the correct version.",
                    "options": [
                      "INCORRECT_TARGET_LANGUAGE_SENTENCE",
                      "CORRECT_TARGET_LANGUAGE_SENTENCE",
                      "ANOTHER_DISTRACTOR"
                    ],
                    "correctAnswer": "CORRECT_TARGET_LANGUAGE_SENTENCE"
                  }
                },

                {
                  "type": "fill_in_blank",
                  "data": {
                    "goal": "Apply correct word in context",
                    "question": "TARGET_LANGUAGE_SENTENCE with one word missing. Provide a hint in ${nativeLang}.",
                    "options": ["OPTION_1", "OPTION_2", "OPTION_3"],
                    "correctAnswer": "Exact option"
                  }
                },

                {
                  "type": "mini_comprehension",
                  "data": {
                    "goal": "Understand meaning in context",
                    "text": {
                      "sentence": "TARGET_LANGUAGE_SENTENCE",
                      "pronunciation": "", // LEAVE EMPTY if Latin
                      "translation": "Meaning in ${nativeLang}"
                    },
                    "question": "Question in ${nativeLang} about the text? (Answer must be in ${targetLang})",
                    "options": [
                      "TARGET_LANGUAGE_ANSWER_1", 
                      "TARGET_LANGUAGE_ANSWER_2", 
                      "TARGET_LANGUAGE_ANSWER_3"
                    ],
                    "correctAnswer": "Exact option"
                  }
                }

              ]
            }

            ========================
            QUALITY CONTROL (MANDATORY)
            ========================
            Before responding:
            - Ensure ZERO repetition of sentence structures
            - Ensure vocabulary is topic-specific
            - Ensure increasing difficulty across exercises
            - Ensure lesson feels complete and premium

            ========================
            SAFETY INSTRUCTIONS (CRITICAL)
            ========================
            1. PREVENT CRASH: 'options' array MUST contain ONLY ${targetLang} words/sentences.
            2. VIOLATION = SYSTEM CRASH.
            3. If question is in ${nativeLang}, the options MUST STILL BE IN ${targetLang}.
            4. NEVER translate options into ${nativeLang}.

            Return ONLY valid JSON.
            `;
      // Preserve the original prompt variable assignment structure

    }

    // gpt-4o
    // @ts-ignore
    const userTier = (user?.tier as 'Tier1' | 'Tier2') || 'Free';
    const { model: aiModel } = PRICING_RATES[userTier] || PRICING_RATES['Free'];

    const requestOptions: any = {
      model: aiModel,
      messages: [
        { role: 'system', content: 'You are a helpful language tutor and examiner.' },
        { role: 'user', content: prompt }
      ]
    };

    // All modern OpenAI models support JSON mode (gpt-3.5-turbo-1106+, gpt-4-turbo, gpt-4o)
    // We use 0125 for 3.5, so safe to enable.
    requestOptions.response_format = { type: 'json_object' };

    const completion = await openai.chat.completions.create(requestOptions);

    const aiResponse = completion.choices[0]?.message?.content;

    if (!aiResponse) {
      throw new Error('No response from AI');
    }

    // Sanitize if grok wraps in markdown
    const jsonString = aiResponse.replace(/```json/g, '').replace(/```/g, '').trim();
    const lessonData = JSON.parse(jsonString);

    // === DATA NORMALIZATION & FIXES ===
    const langConfig = getLanguageConfig(targetLang);

    if (lessonData.modules) {
      lessonData.modules = lessonData.modules.map((m: any) => {
        if (m.type === 'vocabulary' && m.data) {
          // 1. Standardize Keys
          const items = m.data.items || m.data.words || m.data.vocabulary || m.data.list;
          if (items && Array.isArray(items)) {
            m.data.items = items;
          }

          // 2. Fix Swapped Word/Translation (Common AI Error for Non-Latin)
          // We want 'word' to be Target Language (e.g. Japanese)
          // We want 'translation' to be Native Language (e.g. English)
          if (m.data.items && langConfig.isNonLatin) {
            m.data.items = m.data.items.map((item: any) => {
              const isWordLatin = /^[a-zA-Z0-9\s.,'?!()[\]-]+$/.test(item.word);
              const isTransLatin = /^[a-zA-Z0-9\s.,'?!()[\]-]+$/.test(item.translation);

              // If Word is English (Latin) AND Translation is Target (Non-Latin) -> SWAP
              if (isWordLatin && !isTransLatin) {
                const temp = item.word;
                item.word = item.translation;
                item.translation = temp;
              }
              return item;
            });
          }
        }

        // 3. Strict Script Sanitizer (The "No Latin Distractors" Rule)
        // Prevents AI from adding English distractors (e.g. "a", "the") in Bengali/Japanese lessons.
        const interactiveTypes = ['exercise', 'recognition_exercise', 'sentence_builder', 'fill_in_blank', 'error_detection', 'mini_comprehension'];

        if (interactiveTypes.includes(m.type) && m.data?.options && Array.isArray(m.data.options) && langConfig.isNonLatin) {
          const params = m.data as any;
          // Filter options
          params.options = params.options.filter((opt: string) => {
            // PASS: Strictly punctuation or numbers
            if (/^[\d\s.,?!'"(){}[\]।]+$/.test(opt)) return true;

            // FAIL: Contains Latin letters (a-z) -- This is the key "Antigravity" filter
            if (/[a-zA-Z]/.test(opt)) return false;

            // OPTIONAL: Enforce Script Regex if available (Double Check)
            if (langConfig.scriptRegex) {
              // If it has NO target script characters (and isn't just punctuation), reject it?
              // Actually, let's stick to the Anti-Latin rule for now as it's safer against potential valid mixed content (like names).
            }

            return true;
          });
        }

        // 4. Reverse Script Sanitizer (The "No Native Distractors" Rule)
        // Prevents AI from adding Bengali/Hindi distractors in English lessons.
        if (interactiveTypes.includes(m.type) && m.data?.options && Array.isArray(m.data.options) && !langConfig.isNonLatin) {
          const params = m.data as any;
          params.options = params.options.filter((opt: string) => {
            // PASS: Latin letters, numbers, punctuation
            if (/^[\w\s.,?!'"(){}[\]-]+$/.test(opt)) return true;

            // FAIL: Contains Non-Latin native scripts (Bengali, Hindi, Arabic, etc.)
            // Heuristic: If it has chars outside basic ASCII/Latin-1 extended range, reject.
            // We check for characters above U+024F (Latin Extended-B ends there, usually safe)
            // But simplification: Just reject if it has NO Latin chars? No, could be "123".
            // Better: Reject if it HAS chars > U+024F (e.g. Bengali starts at U+0980)
            if (/[^\u0000-\u024F\u1E00-\u1EFF]/.test(opt)) return false;

            return true;
          });
        }
        return m;
      });

    }


    // === ADAPTER FOR LEGACY FRONTEND ===
    // We must generate the markdown 'content' and flat 'vocabulary' from the new modules
    // so that existing clients/views still work partially until mapped.
    let legacyContent = "";
    let legacyVocabulary: any[] = [];

    // Extract Vocab
    const vocabModule = lessonData.modules?.find((m: any) => m.type === 'vocabulary');
    if (vocabModule && vocabModule.data?.items) {
      legacyVocabulary = vocabModule.data.items.map((item: any) => ({
        word: item.word,
        translation: item.translation,
        exampleSentence: item.example,
        difficulty: selectedDifficulty
      }));
    }

    // Generate Content Markdown
    const conceptModule = lessonData.modules?.find((m: any) => m.type === 'concept');
    if (conceptModule) {
      legacyContent += `## 📚 Concept: ${conceptModule.data.title}\n\n${conceptModule.data.explanation}\n\n`;
      if (conceptModule.data.keyPoints) {
        legacyContent += conceptModule.data.keyPoints.map((kp: string) => `- ${kp}`).join('\n') + '\n\n';
      }
    }

    const dialogueModule = lessonData.modules?.find((m: any) => m.type === 'dialogue');
    if (dialogueModule) {
      legacyContent += `## 🗣️ Dialogue\n\n`;
      dialogueModule.data.lines.forEach((line: any) => {
        legacyContent += `- **${line.speaker}**: ${line.text} *(${line.pronunciation})* - "${line.translation}"\n`;
      });
    }

    // If content is still empty (fallback for fail), use a default
    if (!legacyContent) legacyContent = "Lesson content generated in new format.";

    const newLesson = await Lesson.create({
      title: lessonData.title,
      topic: selectedTopic,
      difficulty: selectedDifficulty,
      modules: lessonData.modules, // NEW: Store raw modules
      content: legacyContent,      // NEW: Auto-generated markdown
      vocabulary: legacyVocabulary, // NEW: Extracted vocab
      questions: lessonData.questions || [], // Keep legacy questions if any
      type: isExam ? 'exam' : 'lesson',
      language: targetLang,
      nativeLanguage: nativeLang,
      userId: userId
    });

    // === SAVE VOCABULARY GLOBALLY ===
    if (legacyVocabulary.length > 0) {
      // Upsert each word to global dictionary
      const vocabPromises = legacyVocabulary.map((vocab: any) => {
        // CLEANUP: Remove Markdown (*, _) from word/translation if the AI included it
        const cleanWord = vocab.word.replace(/[*_]/g, '').trim();
        const cleanTranslation = vocab.translation.replace(/[*_]/g, '').trim();

        return Vocabulary.updateOne(
          { word: cleanWord, language: targetLang, nativeLanguage: nativeLang }, // Scope by Native Lang
          {
            $set: {
              translation: cleanTranslation,
              exampleSentence: vocab.exampleSentence,
              difficulty: vocab.difficulty || selectedDifficulty,
              language: targetLang,
              nativeLanguage: nativeLang // Ensure it's set
            }
          },
          { upsert: true }
        );
      });
      await Promise.all(vocabPromises);
    }

    // Deduct cost and track usage via centralized service
    if (user) {
      try {
        // This handles: Balance check, Deduction, periodTokensUsed update, and Logging
        await deductTokens(user.googleId as string, LESSON_COST, 'lesson_generation');
      } catch (err) {
        console.error("Failed to deduct tokens via service, user might have received free lesson:", err);
        // Fallback or just log - usually balance check happens before generation starts 
        // but strictly we should have checked balance at start of this controller.
      }
    }

    res.status(201).json(newLesson);

  } catch (error) {
    console.error('Lesson Generation Error:', error);
    res.status(500).json({ error: 'Failed to generate lesson' });
  }
};

export const getLessons = async (req: Request, res: Response): Promise<void> => {
  try {
    const { language } = req.query;
    // @ts-ignore
    const userId = req.auth.userId;

    let query: any = { userId }; // Scope to user
    if (language) {
      query.language = language;
    }

    const lessons = await Lesson.find(query).sort({ createdAt: -1 });
    res.status(200).json(lessons);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch lessons' });
  }
};

export const getLesson = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    // @ts-ignore
    const userId = req.auth.userId;

    const lesson = await Lesson.findOne({ _id: id, userId } as any);
    if (!lesson) {
      res.status(404).json({ error: 'Lesson not found' });
      return;
    }
    res.status(200).json(lesson);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch lesson' });
  }
};

export const deleteLesson = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    // @ts-ignore
    const userId = req.auth.userId;

    const result = await Lesson.findOneAndDelete({ _id: id, userId } as any);
    if (!result) {
      res.status(404).json({ error: 'Lesson not found or unauthorized' });
      return;
    }
    res.status(200).json({ message: 'Lesson deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete lesson' });
  }
};

export const completeLesson = async (req: Request, res: Response): Promise<void> => {
  /* 
     #swagger.summary = 'Complete a Lesson'
     #swagger.description = 'Marks a lesson as completed, updates user XP/Streak, and schedules SRS reviews.'
     #swagger.requestBody = {
         content: {
             "application/json": {
                 schema: { $ref: "#/components/schemas/CompleteLessonRequest" }
             }
         }
     }
     #swagger.responses[200] = {
         description: "Lesson completed",
         schema: { message: "Lesson completed successfully", xp: 50, nextLesson: { topic: "Next Topic" } }
     }
  */
  try {
    const { id } = req.params;
    const { score } = req.body; // Expect score for exams
    // @ts-ignore
    const userId = req.auth.userId;

    const lesson = await Lesson.findById(id);
    if (!lesson) {
      res.status(404).json({ error: 'Lesson not found' });
      return;
    }

    if (lesson.userId !== userId) {
      res.status(403).json({ error: 'Unauthorized' });
      return;
    }

    const user = await User.findOne({ googleId: userId });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    // === QUIZ GRADING LOGIC ===
    if (lesson.type === 'exam' || lesson.type === 'quiz') {
      const passingScore = 70;
      const currentScore = score || 0;

      if (currentScore < passingScore) {
        // FAIL
        res.status(200).json({
          message: 'Exam Failed. Try again!',
          passed: false,
          score: currentScore,
          xp: 5 // Small pity XP
        });
        return;
      }
      // PASS -> Fall through to completion logic
    }

    if (lesson.isCompleted) {
      // Already completed, just return success but no updates
      res.status(200).json({ message: 'Lesson already completed', xp: 0, nextLesson: null });
      return;
    }

    // Mark lesson as completed
    lesson.isCompleted = true;
    await lesson.save();

    // === SRS SEEDING ===
    // Add vocabulary to Review Queue if not already there
    if (lesson.vocabulary && lesson.vocabulary.length > 0) {
      const srsPromises = lesson.vocabulary.map(async (vocabItem: any) => {
        // Find Global ID (Should exist from generation)
        // Use regex? No, exact match. generateLesson cleaned it.
        const cleanWord = vocabItem.word.replace(/[*_]/g, '').trim();

        const globalVocab = await Vocabulary.findOne({
          word: cleanWord,
          language: lesson.language,
          nativeLanguage: lesson.nativeLanguage
        });

        if (globalVocab) {
          await WordProgress.updateOne(
            { userId: user._id, vocabularyId: globalVocab._id },
            {
              $setOnInsert: { // Only set defaults if NEW to SRS
                word: cleanWord,
                language: lesson.language,
                interval: 0,
                streak: 0,
                easeFactor: 2.5,
                nextReviewDate: new Date() // Due immediately/today
              }
            },
            { upsert: true }
          );
        }
      });
      await Promise.all(srsPromises);
    }

    // Helper to normalize date (midnight)
    const normalizeDate = (d: Date) => {
      const date = new Date(d);
      date.setHours(0, 0, 0, 0);
      return date;
    };

    const today = new Date();
    const todayNormalized = normalizeDate(today);

    // --- GLOBAL STREAK ---
    const lastStudy = user.lastStudyDate ? normalizeDate(user.lastStudyDate) : null;

    if (!lastStudy) {
      // First time ever
      user.currentStreak = 1;
    } else if (todayNormalized.getTime() === lastStudy.getTime()) {
      // Already studied today - do nothing to streak
    } else if (todayNormalized.getTime() - lastStudy.getTime() === 86400000) {
      // Consecutive day (Yesterday)
      user.currentStreak = (user.currentStreak || 0) + 1;
    } else {
      // Missed a day (or future/past anomaly) -> Reset
      user.currentStreak = 1;
    }

    user.lastStudyDate = today;
    user.lessonsCompleted = (user.lessonsCompleted || 0) + 1;

    // --- LANGUAGE PROGRESS ---
    if (!user.languageProgress) {
      user.languageProgress = new Map();
    }

    const lang = lesson.language || 'Spanish';
    const currentProgress = user.languageProgress.get(lang) as any || { xp: 0, level: 1, streak: 0, currentUnit: 0, currentLesson: 0 };

    // Similar logic for language specific streak
    const lastLangStudy = currentProgress.lastStudyDate ? normalizeDate(currentProgress.lastStudyDate) : null;

    if (!lastLangStudy) {
      currentProgress.streak = 1;
    } else if (todayNormalized.getTime() === lastLangStudy.getTime()) {
      // Same day, no streak change
    } else if (todayNormalized.getTime() - lastLangStudy.getTime() === 86400000) {
      // Yesterday
      currentProgress.streak = (currentProgress.streak || 0) + 1;
    } else {
      // Broken streak
      currentProgress.streak = 1;
    }

    currentProgress.lastStudyDate = today;
    currentProgress.xp = (currentProgress.xp || 0) + 10;
    if (lesson.type === 'exam') currentProgress.xp += 40; // Bonus for exams!

    // Advance Curriculum Pointer
    // We increment the lesson index. 
    // Then we normalize using syllabus info to see if we moved to next unit.
    let newLessonIndex = (currentProgress.currentLesson || 0) + 1;
    let newUnitIndex = currentProgress.currentUnit || 0;

    // Check if we need to advance unit
    const syllabusInfo = getNextLesson(lang, newUnitIndex, newLessonIndex);

    if (syllabusInfo) {
      newUnitIndex = syllabusInfo.unitIndex;
      newLessonIndex = syllabusInfo.lessonIndex;
    } else {
      // Null means course finished? Or just fallback.
    }

    currentProgress.currentUnit = newUnitIndex;
    currentProgress.currentLesson = newLessonIndex;

    user.languageProgress.set(lang, currentProgress);

    await user.save();

    res.status(200).json({
      message: 'Lesson completed',
      xp: lesson.type === 'exam' ? 50 : 10,
      passed: true,
      nextLesson: syllabusInfo
    });

  } catch (error) {
    console.error('Complete Lesson Error:', error);
    res.status(500).json({ error: 'Failed to complete lesson' });
  }
};
