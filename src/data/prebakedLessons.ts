/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

/**
 * Pre-baked Curated Lessons for Instant Sub-100ms Delivery
 * Solves the 8-15s OpenAI generation delay for standard beginner lessons.
 */

export interface PrebakedModule {
    type: 'concept' | 'vocabulary' | 'dialogue' | 'recognition_exercise' | 'structure_focus' | 'sentence_builder' | 'fill_in_blank' | 'error_detection' | 'mini_comprehension';
    data: any;
}

export interface PrebakedLessonData {
    title: string;
    topic: string;
    difficulty: 'beginner' | 'intermediate' | 'advanced';
    modules: PrebakedModule[];
    vocabulary: Array<{
        word: string;
        translation: string;
        exampleSentence: string;
        difficulty: 'beginner' | 'intermediate' | 'advanced';
    }>;
}

// Map key: `${language.toLowerCase()}_${lessonKey}`
export const PREBAKED_CATALOG: Record<string, PrebakedLessonData> = {
    // ==========================================
    // SPANISH (Español)
    // ==========================================
    'spanish_u1l1': {
        title: 'The Basics (Hello & Goodbye)',
        topic: 'Greetings',
        difficulty: 'beginner',
        vocabulary: [
            { word: '¡Hola!', translation: 'Hello!', exampleSentence: '¡Hola! ¿Cómo estás?', difficulty: 'beginner' },
            { word: 'Buenos días', translation: 'Good morning', exampleSentence: 'Buenos días, señor Carlos.', difficulty: 'beginner' },
            { word: 'Buenas tardes', translation: 'Good afternoon', exampleSentence: 'Buenas tardes a todos.', difficulty: 'beginner' },
            { word: 'Buenas noches', translation: 'Good evening / Good night', exampleSentence: 'Buenas noches, hasta mañana.', difficulty: 'beginner' },
            { word: 'Adiós', translation: 'Goodbye', exampleSentence: 'Adiós, que tengas buen día.', difficulty: 'beginner' },
            { word: 'Hasta luego', translation: 'See you later', exampleSentence: 'Hasta luego, amigo.', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Essential Greetings in Spanish',
                    explanation: 'In Spanish, greeting someone warmly is part of everyday culture. Time of day determines whether you use Buenos días (morning), Buenas tardes (afternoon), or Buenas noches (evening/night).',
                    keyPoints: [
                        '¡Hola! can be used at any time of day, formally or informally.',
                        'Buenos días is used from dawn until lunchtime (around 12:00-14:00).',
                        'Buenas tardes is used from lunchtime until sunset.',
                        'Buenas noches functions as both "Good evening" and "Good night".'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: '¡Hola!', translation: 'Hello!', pronunciation: '', example: '¡Hola! ¿Cómo estás?' },
                        { word: 'Buenos días', translation: 'Good morning', pronunciation: '', example: 'Buenos días, Carlos.' },
                        { word: 'Buenas tardes', translation: 'Good afternoon', pronunciation: '', example: 'Buenas tardes, señora María.' },
                        { word: 'Buenas noches', translation: 'Good evening / Good night', pronunciation: '', example: 'Buenas noches a todos.' },
                        { word: 'Adiós', translation: 'Goodbye', pronunciation: '', example: 'Adiós, nos vemos mañana.' },
                        { word: 'Hasta luego', translation: 'See you later', pronunciation: '', example: 'Hasta luego, amigo.' }
                    ]
                }
            },
            {
                type: 'dialogue',
                data: {
                    lines: [
                        { speaker: 'Carlos', text: '¡Hola! Buenos días, Elena.', pronunciation: '', translation: 'Hello! Good morning, Elena.' },
                        { speaker: 'Elena', text: '¡Buenos días, Carlos! ¿Cómo estás?', pronunciation: '', translation: 'Good morning, Carlos! How are you?' },
                        { speaker: 'Carlos', text: 'Muy bien, gracias. ¡Hasta luego!', pronunciation: '', translation: 'Very well, thank you. See you later!' },
                        { speaker: 'Elena', text: '¡Adiós, Carlos!', pronunciation: '', translation: 'Goodbye, Carlos!' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Recognize the universal Spanish greeting',
                    question: 'How do you say "Hello" in Spanish?',
                    options: ['¡Hola!', 'Adiós', 'Gracias', 'Por favor'],
                    correctAnswer: '¡Hola!',
                    explanation: '¡Hola! is the standard, universal Spanish greeting.'
                }
            },
            {
                type: 'fill_in_blank',
                data: {
                    goal: 'Complete the morning greeting',
                    question: 'Buenos ______ (Hint: Good morning)',
                    options: ['días', 'noches', 'tardes'],
                    correctAnswer: 'días',
                    explanation: '"Buenos días" translates to "Good morning" in Spanish.'
                }
            },
            {
                type: 'sentence_builder',
                data: {
                    goal: 'Build a natural farewell',
                    question: 'Construct: "See you later, friend!"',
                    options: ['¡Hasta', 'luego,', 'amigo!'],
                    correctAnswer: '¡Hasta luego, amigo!'
                }
            },
            {
                type: 'error_detection',
                data: {
                    goal: 'Select the grammatically natural phrase',
                    question: 'Which of the following is the correct evening greeting?',
                    options: ['Buenas noches', 'Buen noches', 'Buenos noche'],
                    correctAnswer: 'Buenas noches'
                }
            },
            {
                type: 'mini_comprehension',
                data: {
                    goal: 'Understand a polite greeting interaction',
                    text: {
                        sentence: '¡Buenas tardes! Mucho gusto en saludarte.',
                        pronunciation: '',
                        translation: 'Good afternoon! Nice to greet you.'
                    },
                    question: 'What time of day is this greeting appropriate?',
                    options: ['In the afternoon', 'In the early morning before sunrise', 'Late at midnight'],
                    correctAnswer: 'In the afternoon',
                    explanation: '"Buenas tardes" is used in the afternoon.'
                }
            }
        ]
    },

    'spanish_u1l2': {
        title: 'Introductions (I am...)',
        topic: 'Introductions',
        difficulty: 'beginner',
        vocabulary: [
            { word: 'Me llamo...', translation: 'My name is...', exampleSentence: 'Me llamo Alex.', difficulty: 'beginner' },
            { word: '¿Cómo te llamas?', translation: 'What is your name?', exampleSentence: 'Hola, ¿cómo te llamas tú?', difficulty: 'beginner' },
            { word: 'Mucho gusto', translation: 'Nice to meet you', exampleSentence: 'Mucho gusto en conocerte.', difficulty: 'beginner' },
            { word: 'Soy de...', translation: 'I am from...', exampleSentence: 'Soy de Madrid.', difficulty: 'beginner' },
            { word: '¿De dónde eres?', translation: 'Where are you from?', exampleSentence: '¿De dónde eres tú?', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Introducing Yourself in Spanish',
                    explanation: 'To say your name, the most natural phrase is "Me llamo..." (literally: I call myself). When you meet someone for the first time, reply with "Mucho gusto" (Nice to meet you).',
                    keyPoints: [
                        '"Me llamo [Name]" = My name is [Name].',
                        '"¿Cómo te llamas?" = What is your name? (informal)',
                        '"Mucho gusto" = Nice to meet you.',
                        '"Soy de [Country/City]" = I am from [Country/City].'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: 'Me llamo...', translation: 'My name is...', pronunciation: '', example: 'Me llamo Alex.' },
                        { word: '¿Cómo te llamas?', translation: 'What is your name?', pronunciation: '', example: '¿Cómo te llamas tú?' },
                        { word: 'Mucho gusto', translation: 'Nice to meet you', pronunciation: '', example: 'Mucho gusto, señor.' },
                        { word: 'Soy de...', translation: 'I am from...', pronunciation: '', example: 'Soy de España.' },
                        { word: '¿De dónde eres?', translation: 'Where are you from?', pronunciation: '', example: '¿De dónde eres tú?' }
                    ]
                }
            },
            {
                type: 'dialogue',
                data: {
                    lines: [
                        { speaker: 'Mateo', text: '¡Hola! Me llamo Mateo. ¿Cómo te llamas?', pronunciation: '', translation: 'Hello! My name is Mateo. What is your name?' },
                        { speaker: 'Sofia', text: '¡Hola Mateo! Me llamo Sofia. Mucho gusto.', pronunciation: '', translation: 'Hello Mateo! My name is Sofia. Nice to meet you.' },
                        { speaker: 'Mateo', text: 'Mucho gusto. ¿De dónde eres?', pronunciation: '', translation: 'Nice to meet you. Where are you from?' },
                        { speaker: 'Sofia', text: 'Soy de México. ¿Y tú?', pronunciation: '', translation: 'I am from Mexico. And you?' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Identify self-introduction',
                    question: 'How do you say "My name is" in Spanish?',
                    options: ['Me llamo', '¿De dónde eres?', 'Hasta luego', 'Por favor'],
                    correctAnswer: 'Me llamo',
                    explanation: '"Me llamo" literally translates to "I call myself" and is used to state your name.'
                }
            },
            {
                type: 'sentence_builder',
                data: {
                    goal: 'Ask someone their origin',
                    question: 'Construct: "¿De dónde eres tú?"',
                    options: ['¿De', 'dónde', 'eres', 'tú?'],
                    correctAnswer: '¿De dónde eres tú?'
                }
            }
        ]
    },

    'spanish_u1l3': {
        title: 'Start Speaking (Yes/No/Please)',
        topic: 'Basics',
        difficulty: 'beginner',
        vocabulary: [
            { word: 'Sí', translation: 'Yes', exampleSentence: 'Sí, hablo un poco de español.', difficulty: 'beginner' },
            { word: 'No', translation: 'No', exampleSentence: 'No, gracias.', difficulty: 'beginner' },
            { word: 'Por favor', translation: 'Please', exampleSentence: 'Un café, por favor.', difficulty: 'beginner' },
            { word: 'Muchas gracias', translation: 'Thank you very much', exampleSentence: 'Muchas gracias por tu ayuda.', difficulty: 'beginner' },
            { word: 'De nada', translation: 'You are welcome', exampleSentence: 'De nada, un placer.', difficulty: 'beginner' },
            { word: 'Disculpe / Perdón', translation: 'Excuse me / Sorry', exampleSentence: 'Disculpe, ¿dónde está el baño?', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Polite Expressions in Everyday Spanish',
                    explanation: 'Politeness opens doors when traveling or speaking with native speakers. Using "Por favor" (Please) and "Muchas gracias" (Thank you very much) is essential.',
                    keyPoints: [
                        '"Por favor" = Please.',
                        '"Muchas gracias" = Thank you very much.',
                        '"De nada" = You are welcome (literally: of nothing).',
                        '"Disculpe" = Excuse me (formal/polite to get attention).'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: 'Por favor', translation: 'Please', pronunciation: '', example: 'Agua, por favor.' },
                        { word: 'Muchas gracias', translation: 'Thank you very much', pronunciation: '', example: 'Muchas gracias por todo.' },
                        { word: 'De nada', translation: 'You are welcome', pronunciation: '', example: 'De nada, amigo.' },
                        { word: 'Disculpe', translation: 'Excuse me', pronunciation: '', example: 'Disculpe, una pregunta.' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Express gratitude',
                    question: 'How do you say "Thank you very much" in Spanish?',
                    options: ['Muchas gracias', 'Por favor', 'De nada', 'Disculpe'],
                    correctAnswer: 'Muchas gracias',
                    explanation: '"Muchas gracias" means "Thank you very much".'
                }
            }
        ]
    },

    // ==========================================
    // FRENCH (Français)
    // ==========================================
    'french_u1l1': {
        title: 'The Basics (Hello & Goodbye)',
        topic: 'Greetings',
        difficulty: 'beginner',
        vocabulary: [
            { word: 'Bonjour', translation: 'Hello / Good morning', exampleSentence: 'Bonjour, comment allez-vous ?', difficulty: 'beginner' },
            { word: 'Bonsoir', translation: 'Good evening', exampleSentence: 'Bonsoir madame.', difficulty: 'beginner' },
            { word: 'Salut', translation: 'Hi / Bye (informal)', exampleSentence: 'Salut Thomas !', difficulty: 'beginner' },
            { word: 'Au revoir', translation: 'Goodbye', exampleSentence: 'Au revoir et bonne journée !', difficulty: 'beginner' },
            { word: 'À bientôt', translation: 'See you soon', exampleSentence: 'À bientôt mes amis.', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Greeting in French with Politeness',
                    explanation: 'French culture values greeting etiquette. "Bonjour" is used during the day, while "Bonsoir" is used in the evening. "Salut" is reserved for close friends.',
                    keyPoints: [
                        '"Bonjour" is polite and universally accepted everywhere.',
                        '"Bonsoir" replaces Bonjour when night begins.',
                        '"Au revoir" is the standard way to say goodbye.'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: 'Bonjour', translation: 'Hello / Good day', pronunciation: '', example: 'Bonjour monsieur.' },
                        { word: 'Bonsoir', translation: 'Good evening', pronunciation: '', example: 'Bonsoir à tous.' },
                        { word: 'Au revoir', translation: 'Goodbye', pronunciation: '', example: 'Au revoir, à demain.' },
                        { word: 'À bientôt', translation: 'See you soon', pronunciation: '', example: 'À bientôt !' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Identify the universal French greeting',
                    question: 'How do you politely say "Hello" in French?',
                    options: ['Bonjour', 'Au revoir', 'Merci', 'Oui'],
                    correctAnswer: 'Bonjour',
                    explanation: '"Bonjour" is the primary French greeting.'
                }
            }
        ]
    },

    // ==========================================
    // GERMAN (Deutsch)
    // ==========================================
    'german_u1l1': {
        title: 'The Basics (Hello & Goodbye)',
        topic: 'Greetings',
        difficulty: 'beginner',
        vocabulary: [
            { word: 'Hallo', translation: 'Hello', exampleSentence: 'Hallo, wie geht es dir?', difficulty: 'beginner' },
            { word: 'Guten Morgen', translation: 'Good morning', exampleSentence: 'Guten Morgen, Herr Müller.', difficulty: 'beginner' },
            { word: 'Guten Tag', translation: 'Good day / Hello', exampleSentence: 'Guten Tag zusammen.', difficulty: 'beginner' },
            { word: 'Guten Abend', translation: 'Good evening', exampleSentence: 'Guten Abend allerseits.', difficulty: 'beginner' },
            { word: 'Auf Wiedersehen', translation: 'Goodbye (formal)', exampleSentence: 'Auf Wiedersehen und schönen Tag!', difficulty: 'beginner' },
            { word: 'Tschüss', translation: 'Bye (informal)', exampleSentence: 'Tschüss, bis morgen!', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Daily Greetings in German',
                    explanation: 'German greetings depend on formality and time of day. "Guten Tag" is the standard daytime greeting, while "Tschüss" is common among peers for goodbye.',
                    keyPoints: [
                        '"Hallo" is widely used in casual and semi-formal contexts.',
                        '"Guten Morgen" is used until around 11:00 AM.',
                        '"Guten Tag" is the standard day greeting.',
                        '"Auf Wiedersehen" is polite and formal.'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: 'Hallo', translation: 'Hello', pronunciation: '', example: 'Hallo Anna!' },
                        { word: 'Guten Morgen', translation: 'Good morning', pronunciation: '', example: 'Guten Morgen!' },
                        { word: 'Guten Tag', translation: 'Good day', pronunciation: '', example: 'Guten Tag, wie gehts?' },
                        { word: 'Tschüss', translation: 'Bye', pronunciation: '', example: 'Tschüss, bis bald!' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Identify German morning greeting',
                    question: 'How do you say "Good morning" in German?',
                    options: ['Guten Morgen', 'Guten Abend', 'Tschüss', 'Danke'],
                    correctAnswer: 'Guten Morgen',
                    explanation: '"Guten Morgen" means "Good morning" in German.'
                }
            }
        ]
    },

    // ==========================================
    // JAPANESE (日本語)
    // ==========================================
    'japanese_u1l1': {
        title: 'The Basics (Hello & Goodbye)',
        topic: 'Greetings',
        difficulty: 'beginner',
        vocabulary: [
            { word: 'こんにちは', translation: 'Hello / Good afternoon', exampleSentence: 'こんにちは、お元気ですか？', difficulty: 'beginner' },
            { word: 'おはようございます', translation: 'Good morning (polite)', exampleSentence: '先生、おはようございます。', difficulty: 'beginner' },
            { word: 'こんばんは', translation: 'Good evening', exampleSentence: '皆さん、こんばんは。', difficulty: 'beginner' },
            { word: 'さようなら', translation: 'Goodbye', exampleSentence: '先生、さようなら。', difficulty: 'beginner' },
            { word: 'じゃあね', translation: 'See you (informal)', exampleSentence: 'じゃあね、また明日！', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Japanese Everyday Greetings',
                    explanation: 'In Japanese, greetings reflect respect and time of day. おはようございます (Ohayou gozaimasu) is used in the morning, while こんにちは (Konnichiwa) is used during daytime.',
                    keyPoints: [
                        'こんにちは (Konnichiwa) is used from late morning through afternoon.',
                        'おはようございます (Ohayou gozaimasu) is polite for "Good morning".',
                        'こんばんは (Konbanwa) is used in the evening after dark.'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: 'こんにちは', translation: 'Hello / Good afternoon', pronunciation: 'Konnichiwa', example: 'こんにちは！' },
                        { word: 'おはようございます', translation: 'Good morning', pronunciation: 'Ohayou gozaimasu', example: 'おはようございます！' },
                        { word: 'こんばんは', translation: 'Good evening', pronunciation: 'Konbanwa', example: 'こんばんは！' },
                        { word: 'じゃあね', translation: 'See you later', pronunciation: 'Jaa ne', example: 'じゃあね、またね！' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Identify daytime Japanese greeting',
                    question: 'How do you say "Hello / Good day" in Japanese?',
                    options: ['こんにちは', 'さようなら', 'ありがとう', 'はい'],
                    correctAnswer: 'こんにちは',
                    explanation: 'こんにちは (Konnichiwa) is the standard daytime greeting.'
                }
            }
        ]
    },

    // ==========================================
    // ENGLISH
    // ==========================================
    'english_u1l1': {
        title: 'The Basics (Hello & Goodbye)',
        topic: 'Greetings',
        difficulty: 'beginner',
        vocabulary: [
            { word: 'Hello', translation: 'Hello', exampleSentence: 'Hello, how are you today?', difficulty: 'beginner' },
            { word: 'Good morning', translation: 'Good morning', exampleSentence: 'Good morning everyone.', difficulty: 'beginner' },
            { word: 'Good afternoon', translation: 'Good afternoon', exampleSentence: 'Good afternoon, Sir.', difficulty: 'beginner' },
            { word: 'Good evening', translation: 'Good evening', exampleSentence: 'Good evening ladies and gentlemen.', difficulty: 'beginner' },
            { word: 'Goodbye', translation: 'Goodbye', exampleSentence: 'Goodbye, have a nice day!', difficulty: 'beginner' },
            { word: 'See you soon', translation: 'See you soon', exampleSentence: 'See you soon, take care.', difficulty: 'beginner' }
        ],
        modules: [
            {
                type: 'concept',
                data: {
                    title: 'Everyday Greetings in English',
                    explanation: 'In English, greeting people politely sets a friendly tone. "Hello" or "Hi" can be used at any time. For formal settings, use the time of day.',
                    keyPoints: [
                        '"Hello" is universal and works in any setting.',
                        '"Good morning" is used until 12:00 PM.',
                        '"Good afternoon" is used from 12:00 PM to about 5:00 PM.',
                        '"Good evening" is used after 5:00 PM.'
                    ]
                }
            },
            {
                type: 'vocabulary',
                data: {
                    items: [
                        { word: 'Hello', translation: 'Hello', pronunciation: '', example: 'Hello, nice to meet you.' },
                        { word: 'Good morning', translation: 'Good morning', pronunciation: '', example: 'Good morning, team.' },
                        { word: 'Good afternoon', translation: 'Good afternoon', pronunciation: '', example: 'Good afternoon, Doctor.' },
                        { word: 'Goodbye', translation: 'Goodbye', pronunciation: '', example: 'Goodbye, see you tomorrow.' }
                    ]
                }
            },
            {
                type: 'recognition_exercise',
                data: {
                    goal: 'Identify the universal greeting',
                    question: 'Which is the standard, universal English greeting?',
                    options: ['Hello', 'Goodbye', 'Please', 'Thank you'],
                    correctAnswer: 'Hello',
                    explanation: '"Hello" is the universal English greeting.'
                }
            }
        ]
    }
};

/**
 * Checks if a pre-baked curated lesson exists for the requested language and lesson/topic.
 */
export function getPrebakedLesson(
    targetLang: string,
    topicOrId?: string,
    unitIndex?: number,
    lessonIndex?: number
): PrebakedLessonData | null {
    const langKey = (targetLang || 'spanish').toLowerCase().trim();

    // 1. Check direct lesson id match (e.g. 'u1l1', 'u1l2')
    if (topicOrId) {
        const directKey = `${langKey}_${topicOrId.toLowerCase()}`;
        if (PREBAKED_CATALOG[directKey]) {
            return PREBAKED_CATALOG[directKey];
        }
    }

    // 2. Check by unit and lesson index (defaulting to u1l1 if starting out)
    const uIdx = typeof unitIndex === 'number' ? unitIndex : 0;
    const lIdx = typeof lessonIndex === 'number' ? lessonIndex : 0;

    const indexedKey = `${langKey}_u${uIdx + 1}l${lIdx + 1}`;
    if (PREBAKED_CATALOG[indexedKey]) {
        return PREBAKED_CATALOG[indexedKey];
    }

    // 3. Check topic keywords
    if (topicOrId) {
        const lowerTopic = topicOrId.toLowerCase();
        if (lowerTopic.includes('greet') || lowerTopic.includes('basic') || lowerTopic.includes('create') || lowerTopic.includes('hello')) {
            const fallbackKey = `${langKey}_u1l1`;
            if (PREBAKED_CATALOG[fallbackKey]) {
                return PREBAKED_CATALOG[fallbackKey];
            }
        }
        if (lowerTopic.includes('intro')) {
            const fallbackKey = `${langKey}_u1l2`;
            if (PREBAKED_CATALOG[fallbackKey]) {
                return PREBAKED_CATALOG[fallbackKey];
            }
        }
    }

    // 4. Default Unit 1 Lesson 1 fallback if it's the start
    const defaultKey = `${langKey}_u1l1`;
    if (PREBAKED_CATALOG[defaultKey]) {
        return PREBAKED_CATALOG[defaultKey];
    }

    return null;
}
