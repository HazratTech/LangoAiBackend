/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

export interface SyllabusLesson {
    id: string;
    title: string;
    topic: string;
    context: string;
    type?: 'lesson' | 'exam';
}

export interface SyllabusUnit {
    id: string;
    title: string;
    lessons: SyllabusLesson[];
}

export const UNIVERSAL_CURRICULUM: SyllabusUnit[] = [
    {
        id: 'unit1',
        title: 'Unit 1: Foundations',
        lessons: [
            { id: 'u1l1', title: 'The Basics (Hello & Goodbye)', topic: 'Greetings', context: 'Formal and Informal Greetings.' },
            { id: 'u1l2', title: 'Introductions (I am...)', topic: 'Introductions', context: 'Self-introduction, asking names.' },
            { id: 'u1l3', title: 'Start Speaking (Yes/No/Please)', topic: 'Basics', context: 'Essential survival words (Yes, No, Thank you).' },
            { id: 'u1l4', title: 'How are you?', topic: 'Wellbeing', context: 'Asking about feelings and replying.' },
            { id: 'u1l5', title: 'Numbers 1-10', topic: 'Numbers', context: 'Basic counting.' },
            { id: 'u1l6', title: 'Colors & Shapes', topic: 'Vocabulary', context: 'Red, Blue, Circle, Square.' },
            { id: 'u1l7', title: 'Family Basics', topic: 'Family', context: 'Mother, Father, Sibling.' },
            { id: 'u1l8', title: 'Common Objects', topic: 'Vocabulary', context: 'Book, Pen, Phone, Key.' },
            { id: 'u1l9', title: 'Review: Basic Conversation', topic: 'Review', context: 'Simulating a first meeting.' }
        ]
    },
    {
        id: 'unit2',
        title: 'Unit 2: Daily Life',
        lessons: [
            { id: 'u2l1', title: 'Food & Drink', topic: 'Food', context: 'Bread, Water, Coffee, Fruits.' },
            { id: 'u2l2', title: 'I Like / I Want', topic: 'Verbs', context: 'Expressing desires and preferences.' },
            { id: 'u2l3', title: 'Daily Routine', topic: 'Verbs', context: 'Wake up, Eat, Sleep.' },
            { id: 'u2l4', title: 'Time & Days', topic: 'Time', context: 'Days of the week, telling time.' },
            { id: 'u2l5', title: 'At the Restaurant', topic: 'Roleplay', context: 'Ordering a meal.' },
            { id: 'u2l6', title: 'Shopping Basics', topic: 'Shopping', context: 'How much is this? Buying items.' },
            { id: 'u2l7', title: 'Clothes', topic: 'Vocabulary', context: 'Shirt, Pants, Shoes.' },
            { id: 'u2l8', title: 'Weather', topic: 'Nature', context: 'Sunny, Rainy, Hot, Cold.' },
            { id: 'u2l9', title: 'Review: Day in the Life', topic: 'Review', context: 'Describing a typical day.' }
        ]
    },
    {
        id: 'unit3',
        title: 'Unit 3: Travel & Places',
        lessons: [
            { id: 'u3l1', title: 'Places in the City', topic: 'Places', context: 'School, Hospital, Park, Bank.' },
            { id: 'u3l2', title: 'Directions', topic: 'Directions', context: 'Left, Right, Straight, Near, Far.' },
            { id: 'u3l3', title: 'Transportation', topic: 'Travel', context: 'Bus, Train, Car, Taxi.' },
            { id: 'u3l4', title: 'At the Hotel', topic: 'Travel', context: 'Check-in, Room, Wifi.' },
            { id: 'u3l5', title: 'Buying Tickets', topic: 'Travel', context: 'One ticket to [City].' },
            { id: 'u3l6', title: 'Emergencies', topic: 'Survival', context: 'Help, Doctor, Police.' },
            { id: 'u3l7', title: 'Countries & Nationalities', topic: 'Culture', context: 'Where are you from?' },
            { id: 'u3l8', title: 'Review: The Trip', topic: 'Review', context: 'Navigating a new city.' }
        ]
    },
    {
        id: 'unit4',
        title: 'Unit 4: Socializing & Emotions',
        lessons: [
            { id: 'u4l1', title: 'Emotions', topic: 'Feelings', context: 'Happy, Sad, Angry, Tired.' },
            { id: 'u4l2', title: 'Hobbies', topic: 'Interests', context: 'Sports, Music, Reading.' },
            { id: 'u4l3', title: 'Inviting Friends', topic: 'Social', context: 'Do you want to go to...?' },
            { id: 'u4l4', title: 'Making Plans', topic: 'Social', context: 'When? Where?' },
            { id: 'u4l5', title: 'Past Tense Basics', topic: 'Grammar', context: 'I went, I ate, I did.' },
            { id: 'u4l6', title: 'Future Tense Basics', topic: 'Grammar', context: 'I will go, I will do.' },
            { id: 'u4l7', title: 'Opinions', topic: 'Conversation', context: 'I think, In my opinion.' },
            { id: 'u4l8', title: 'Review: Making Friends', topic: 'Review', context: 'A deeper conversation.' }
        ]
    }
];

export const getNextLesson = (language: string, currentUnitIndex: number, currentLessonIndex: number) => {
    // 1. Always use Universal Curriculum
    const curriculum = UNIVERSAL_CURRICULUM;

    // Check if currentUnit exists
    const currentUnit = curriculum[currentUnitIndex];
    if (!currentUnit) {
        return null; // Course Complete
    }

    const totalLessonsInUnit = currentUnit.lessons.length;

    // RULE: If lessonIndex == totalLessons, IT IS A UNIT EXAM
    if (currentLessonIndex === totalLessonsInUnit) {
        return {
            unitIndex: currentUnitIndex,
            lessonIndex: currentLessonIndex,
            unitTitle: currentUnit.title,
            // Synthetic Lesson for Exam
            id: `exam_u${currentUnitIndex}`,
            title: `Unit ${currentUnitIndex + 1} Exam`,
            topic: `Unit Review: ${currentUnit.title}`,
            context: `The user is finishing ${currentUnit.title}. Create a comprehensive UNIT EXAM/QUIZ to test their knowledge of: ${currentUnit.lessons.map(l => l.topic).join(', ')}.`,
            type: 'exam'
        };
    }

    // RULE: If lessonIndex > totalLessons, Move to Next Unit
    if (currentLessonIndex > totalLessonsInUnit) {
        const nextUnitIndex = currentUnitIndex + 1;
        const nextUnit = curriculum[nextUnitIndex];

        if (!nextUnit) return null; // No more units

        const firstLesson = nextUnit.lessons[0];
        if (!firstLesson) return null;

        return {
            unitIndex: nextUnitIndex,
            lessonIndex: 0,
            unitTitle: nextUnit.title,
            ...firstLesson,
            type: 'lesson'
        };
    }

    // Standard Lesson Return
    const lesson = currentUnit.lessons[currentLessonIndex];
    if (!lesson) return null;

    return {
        unitIndex: currentUnitIndex,
        lessonIndex: currentLessonIndex,
        unitTitle: currentUnit.title,
        ...lesson,
        type: 'lesson'
    };
};
