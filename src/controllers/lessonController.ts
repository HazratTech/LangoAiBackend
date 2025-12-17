import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Lesson from '../models/Lesson.js';
import User from '../models/User.js';
import Vocabulary from '../models/Vocabulary.js';

import { getNextLesson } from '../data/syllabus.js';

export const generateLesson = async (req: Request, res: Response): Promise<void> => {
    try {
        const { topic, difficulty } = req.body;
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
        let contextInstruction = "";
        let syllabusInfo = null;

        // === CURRICULUM ENGINE ===
        if (topic === 'Create' || !topic) {
            // Get current progress for this language
            const progress = user?.languageProgress?.get(targetLang) as { xp: number, level: number, streak: number, currentUnit?: number, currentLesson?: number } | undefined || { currentUnit: 0, currentLesson: 0 };

            syllabusInfo = getNextLesson(targetLang, progress.currentUnit || 0, progress.currentLesson || 0);

            if (syllabusInfo) {
                selectedTopic = syllabusInfo.topic;
                // Add context so AI acts like a mentor knowing where we are
                contextInstruction = `
                CONTEXT: The user is in "${syllabusInfo.unitTitle}".
                LESSON GOAL: Teach "${syllabusInfo.title}".
                PREVIOUS CONTEXT: ${syllabusInfo.context}
                MENTOR PERSONA: Be encouraging and personal. Use the student's name: "${userName}".
                `;

                // Optinally update user progress indices HERE or after completion?
                // For a "Next Lesson" button, we usually advance the pointer *after* they finish.
                // But to prevent regenerating the *same* lesson if they click 'New' again without finishing,
                // we might want to differentiate "View Current" vs "Generate Next".
                // For this MVP, let's assume 'generating' means they are attempting the next step.
                // We will NOT increment DB index here; we'll rely on the frontend or a 'complete' action to advance.
                // However, to ensure *variety* if they play it multiple times, the AI prompt is dynamic.
                // BUT user asked for "Systematic", so it SHOULD be the same lesson content until mastered.
                // actually, let's stick to the syllabus title.
            } else {
                // Course finished? Fallback to random fun
                const funTopics = ['Space Adventure', 'Magic Forest', 'Superheroes', 'Undersea World', 'Dinosaurs'];
                selectedTopic = funTopics[Math.floor(Math.random() * funTopics.length)];
                contextInstruction = `User has finished the main course. Provide a fun, advanced bonus lesson for ${userName}.`;
            }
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
            prompt = `
            You are a friendly, enthusiastic language tutor for a ${nativeLang} speaker named "${userName}" who is learning ${targetLang}.
            ${contextInstruction}
            
            **CURRENT OBJECTIVE**:
            The Syllabus Topic is: "${syllabusInfo ? syllabusInfo.title : selectedTopic}" (This is a generic English title).
            YOUR JOB is to teach this topic **IN ${targetLang}**.
            
            Difficulty: ${selectedDifficulty}
            Context: ${syllabusInfo?.context || ''}
            
            IMPORTANT RULES:
            - **TEACHING LANGUAGE**: You MUST explain EVERYTHING in **${nativeLang}**.
            - **TARGET LANGUAGE**: Only use **${targetLang}** for the words/phrases being taught and examples.
            - **NEVER** write the main explanations in ${targetLang}.
            - Explain concepts in ${nativeLang}.
            - Give examples in ${targetLang}.
            
            **CRITICAL - SCRIPT ADAPTATION**:
            1. **PRONUNCIATION**: For every ${targetLang} word/phrase, you MUST include the pronunciation.
               - **IF ${nativeLang} uses a Non-Latin Script** (e.g., Bengali, Hindi, Arabic, Russian, etc.):
                 - You MUST write the pronunciation in the **${nativeLang} SCRIPT**.
                 - Do NOT use English/Latin characters for pronunciation.
                 - Example (Urdu -> Bengali): "میرا نام" (**মেরা নাম**) - "আমার নাম"
               - **IF ${nativeLang} uses Latin Script** (e.g., English, Spanish, French):
                 - Use standard Romanization.
            
            2. **USER NAME**:
               - Transliterate the user's name "${userName}" into **${nativeLang} script** if it is currently in English.
               - Use this localized name in the dialogue.

            - **TRANSLATE the Lesson Title** "${syllabusInfo ? syllabusInfo.title : selectedTopic}" into ${targetLang} (with ${nativeLang} in brackets) and use that as the "title" in the JSON.
                - **BOLD** (put double asterisks around text) **EVERY SINGLE** ${targetLang} word or phrase.
                - **ALWAYS** provide '(Pronunciation) - "Translation"' after the bold text.
                - In **Field Scenario**, bold the **ENTIRE** ${targetLang} sentence.
                - Use clear line breaks for dialogue.
                - Use > for tips.
              
              - Structure it like this:
                - 👋 **Mission Brief**: 1-2 sentences intro.
                - 🔑 **Key Intel**: Core concepts with pronunciation.
                - 🗣️ **Field Scenario**:
                  - Person A: **[Whole Sentence in ${targetLang}]** ([Pronunciation]) - "[Translation]"
                  - Person B: **[Whole Sentence in ${targetLang}]** ([Pronunciation]) - "[Translation]"
                  (NOTE: Include pronunciation and translation for EVERY dialogue line!)
            
            Return ONLY valid JSON:
            {
                "title": "Translated Title (Original)",
                "content": "## 👋 Mission Brief\n\nShort intro using localized name...\n\n## 🔑 Key Intel\n\n- **La casa** (lah kah-sah) means \"the house\".\n\n## 🗣️ Field Scenario\n\n- A: **¡Hola!** (oh-lah) - \"Hello!\"\n- B: **¡Hola! ¿Cómo estás?** (oh-lah koh-moh es-tas) - \"Hello! How are you?\"",
                "vocabulary": [
                  { "word": "Word in ${targetLang}", "translation": "${nativeLang}", "exampleSentence": "...", "difficulty": "${selectedDifficulty}" }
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

        const newLesson = await Lesson.create({
            title: lessonData.title,
            topic: selectedTopic,
            difficulty: selectedDifficulty,
            content: lessonData.content,
            vocabulary: lessonData.vocabulary,
            questions: lessonData.questions, // Store questions!
            type: isExam ? 'exam' : 'lesson', // Explicit type
            language: targetLang,
            nativeLanguage: nativeLang,
            userId: userId
        });

        // === SAVE VOCABULARY GLOBALLY ===
        if (lessonData.vocabulary && Array.isArray(lessonData.vocabulary)) {
            // Upsert each word to global dictionary
            const vocabPromises = lessonData.vocabulary.map((vocab: any) => {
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
            // Execute in background (don't block response) or await if critical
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
