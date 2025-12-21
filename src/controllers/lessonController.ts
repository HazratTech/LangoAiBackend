import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Lesson from '../models/Lesson.js';
import User from '../models/User.js';
import Vocabulary from '../models/Vocabulary.js';
import WordProgress from '../models/WordProgress.js';

import { getNextLesson } from '../data/syllabus.js';

export const generateLesson = async (req: Request, res: Response): Promise<void> => {
    try {
        const { topic, difficulty, context, title } = req.body;
        // @ts-ignore
        const userId = req.auth.userId;

        // Fetch user to get language and progress
        const user = await User.findOne({ googleId: userId });
        const targetLang = req.body.targetLanguage || user?.targetLanguage || 'Spanish';
        const nativeLang = user?.nativeLanguage || 'English';

        const userName = user?.displayName || 'Student';

        const LESSON_COST = 1;
        if ((user?.tokens || 0) < LESSON_COST) {
            res.status(402).json({ error: 'Insufficient tokens', message: 'Insufficient gems to generate a lesson.' });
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
            // === UNIT EXAM PROMPT ===
            prompt = `
             You are a strict but fair language examiner for ${targetLang}.
             User: "${userName}" (Native: ${nativeLang}).
             
             GOAL: Create a **Unit Review Quiz** to test the user's mastery of: "${syllabusInfo?.unitTitle}".
             Context: ${syllabusInfo?.context}
             
             INSTRUCTIONS:
             1. Content should be a brief encouraging intro.
             2. Generate 5 **Multiple Choice Questions** testing vocabulary/grammar from this unit.
             3. **CRITICAL**: Return the questions in a structured format for the UI.
             
             Return ONLY valid JSON:
             {
               "title": "Unit Exam: ${syllabusInfo?.unitTitle}",
               "content": "Ready to test your skills? Answer the following questions to proceed to the next Unit!",
               "vocabulary": [],
               "questions": [
                  {
                    "question": "What is the ${targetLang} word for 'Apple'?",
                    "options": ["Manzana", "Banana", "Gato", "Perro"],
                    "correctAnswer": "Manzana",
                    "explanation": "Manzana means Apple."
                  },
                  ... (5 questions total)
               ]
             }
             `;
        } else {
            // ... (Standard logic remains same, just ensure previous prompt block is preserved)
            // I will paste the Standard Prompt back here to be safe and complete the block.
            // === PEDAGOGY 2.0: DEEP LEARNING PROMPT ===
            prompt = `
            You are an expert language tutor for **${targetLang}**. User: "${userName}" (Native: ${nativeLang}).
            ${contextInstruction}
            
            **OBJECTIVE**: exact teaching of "${lessonTitle}" in deep detail.
            
            **PEDAGOGICAL STRUCTURE (JSON)**:
            You must output a "Step-by-Step" lesson plan with these modules:
            
            1. **CONCEPT (The Why)**: Explain the grammar rule or cultural context in ${nativeLang}.
            2. **VOCABULARY (The What)**: 5-8 key words/phrases with context.
            3. **DIALOGUE (The How)**: A realistic conversation applying the concept.
            4. **EXERCISES (Active Practice)**: Interactive tasks to test understanding.
            
            **CRITICAL RULES**:
            - **Native Script**: If ${nativeLang} uses non-Latin script (e.g. Arabic, Hindi), YOU MUST WRITE EXPLANATIONS IN THAT SCRIPT.
            - **Pronunciation**: ALWAYS include pronunciation for ${targetLang} text.
            
            **JSON FORMAT**:
            Return ONLY this raw JSON structure:
            {
              "title": "${lessonTitle} in ${targetLang} (${nativeLang})",
              "modules": [
                {
                  "type": "concept",
                  "data": {
                    "title": "Understanding [Concept Name]",
                    "explanation": "Clear explanation in ${nativeLang} about grammar/usage...",
                    "keyPoints": ["Point 1", "Point 2"]
                  }
                },
                {
                  "type": "vocabulary",
                  "data": {
                     "items": [
                        { "word": "${targetLang} Word", "translation": "${nativeLang} Word", "pronunciation": "...", "example": "Sentence in ${targetLang}" }
                     ]
                  }
                },
                {
                  "type": "dialogue",
                  "data": {
                    "lines": [
                      { "speaker": "Maria", "text": "${targetLang} text", "translation": "${nativeLang}", "pronunciation": "..." },
                      { "speaker": "${userName}", "text": "${targetLang} text", "translation": "${nativeLang}", "pronunciation": "..." }
                    ]
                  }
                },
                {
                  "type": "exercise",
                  "data": {
                    "question": "Translate: 'I eat apple'",
                    "type": "sentence_builder",
                    "options": ["Yo", "como", "manzana", "perro"], 
                    "correctAnswer": "Yo como manzana" 
                  }
                },
                {
                    "type": "exercise",
                    "data": {
                        "question": "Fill the blank: Ella ___ (comer) pan.",
                        "type": "fill_in_blank",
                        "options": ["come", "comes", "como"],
                        "correctAnswer": "come"
                    }
                }
              ]
            }
            `;
        }

        // Free: gpt-3.5-turbo-0125
        // Standard (Tier1): gpt-4-turbo (Supports JSON, faster/better than legacy gpt-4)
        // Pro Power (Tier2/3): gpt-4o
        let aiModel = 'gpt-3.5-turbo-0125';
        if (user?.tier === 'Tier1') {
            aiModel = 'gpt-4-turbo';
        } else if (user?.tier === 'Tier2' || user?.tier === 'Tier3') {
            aiModel = 'gpt-4o';
        }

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

        // Deduct cost
        if (user) {
            user.tokens = (user.tokens || 0) - LESSON_COST;
            await user.save();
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
