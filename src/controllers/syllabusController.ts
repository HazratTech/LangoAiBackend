/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import User from '../models/User.js';
import { UNIVERSAL_CURRICULUM, type SyllabusUnit, type SyllabusLesson } from '../data/syllabus.js';
import Lesson from '../models/Lesson.js';

interface EnrichedLesson extends SyllabusLesson {
    status: 'locked' | 'active' | 'completed';
    dbId: string | undefined; // Changed from optional to explicit union
}

interface EnrichedUnit extends SyllabusUnit {
    status: 'locked' | 'active' | 'completed';
    lessons: EnrichedLesson[];
}

export const getSyllabus = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const { language } = req.query;

        const user = await User.findOne({ googleId: userId });
        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        const targetLang = (language as string) || user.targetLanguage || 'Spanish';

        // Get Progress
        const progress = user.languageProgress?.get(targetLang) || {
            currentUnit: 0,
            currentLesson: 0,
            xp: 0,
            level: 1,
            streak: 0
        };

        const currentUnitIdx = progress.currentUnit;
        const currentLessonIdx = progress.currentLesson;

        // Fetch all generic developed lessons for this user to link them
        // This allows us to jump to "Read mode" if already generated
        const existingLessons = await Lesson.find({
            userId,
            language: targetLang
        }).select('title topic _id isCompleted');

        const enrichedCurriculum: EnrichedUnit[] = UNIVERSAL_CURRICULUM.map((unit, uIdx) => {
            let unitStatus: 'locked' | 'active' | 'completed' = 'locked';

            if (uIdx < currentUnitIdx) unitStatus = 'completed';
            else if (uIdx === currentUnitIdx) unitStatus = 'active';

            const enrichedLessons: EnrichedLesson[] = unit.lessons.map((lesson, lIdx) => {
                let status: 'locked' | 'active' | 'completed' = 'locked';

                if (uIdx < currentUnitIdx) {
                    status = 'completed';
                } else if (uIdx === currentUnitIdx) {
                    if (lIdx < currentLessonIdx) status = 'completed';
                    else if (lIdx === currentLessonIdx) status = 'active';
                }

                // Check if we already have a generated lesson for this topic
                // We match loosely by TOPIC since titles might vary slightly in generation
                // Or ideally, we store the 'syllabusId' in the Lesson model. 
                // For MVP, we'll try to match by exact Topic or simplistic Title match
                const existing = existingLessons.find(l => l.topic === lesson.topic && l.title === lesson.title);

                return {
                    ...lesson,
                    status,
                    dbId: existing?._id ? existing._id.toString() : undefined
                };
            });

            return {
                ...unit,
                status: unitStatus,
                lessons: enrichedLessons
            };
        });

        res.json({
            language: targetLang,
            currentUnit: currentUnitIdx,
            currentLesson: currentLessonIdx,
            syllabus: enrichedCurriculum
        });

    } catch (error) {
        console.error('Syllabus Error:', error);
        res.status(500).json({ error: 'Failed to fetch syllabus' });
    }
};
