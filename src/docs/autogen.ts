/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import swaggerAutogen from 'swagger-autogen';

const doc = {
    info: {
        title: 'Langos Engine API',
        description: 'Automatically generated API documentation for Lango Engine.',
        version: '1.0.0',
        contact: {
            name: "Hazrat Ummar Shaikh",
            email: process.env.SUPPORT_EMAIL || "support@example.com",
            url: "https://github.com/ihazratummar"
        },
        license: {
            name: "Langos Non-Commercial & Attribution License 1.0 (Commercial License Required for Production)",
            url: "https://github.com/ihazratummar/LangoAiBackend/blob/main/LICENSE"
        }
    },
    host: process.env.API_HOST || 'localhost:5001',
    basePath: '/api',
    schemes: ['http', 'https'],
    consumes: ['application/json'],
    produces: ['application/json'],
    tags: [
        { name: 'User', description: 'User management and stats' },
        { name: 'Chat', description: 'AI Chat interactions' },
        { name: 'Lessons', description: 'Lesson generation and completion' },
        { name: 'Payments', description: 'Payment processing' }
    ],
    securityDefinitions: {
        bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT'
        }
    },
    security: [
        { bearerAuth: [] }
    ],
    components: {
        schemas: {
            ChatRequest: {
                type: 'object',
                properties: {
                    message: { type: 'string', example: 'Hello AI' },
                    language: { type: 'string', example: 'Spanish' },
                    nativeLanguage: { type: 'string', example: 'English' },
                    mode: { type: 'string', enum: ['PRACTICE', 'LEARN', 'ROLEPLAY'], example: 'PRACTICE' }
                },
                required: ['message']
            },
            ChatResponse: {
                type: 'object',
                properties: {
                    reply: { type: 'string', example: 'Hola, ¿cómo estás?' },
                    audioUrl: { type: 'string', example: 'https://...' },
                    tokensUsed: { type: 'number', example: 15 },
                    remainingTokens: { type: 'number', example: 485 }
                }
            }
        }
    }
};

const outputFile = './src/docs/swagger_output.json';
const endpointsFiles = ['./src/index.ts'];

/* NOTE: If you are using the express router, you must pass in the 'endpointsFiles' only the
root file where the route starts, such as index.js, app.js, routes.js, etc ... */

import fs from 'fs';
import path from 'path';


(async () => {
    await swaggerAutogen({ openapi: '3.0.0' })(outputFile, endpointsFiles, doc);

    // Post-Processing: Auto-Tag routes based on path
    try {
        const filePath = path.resolve(outputFile);
        if (fs.existsSync(filePath)) {
            const fileContent = fs.readFileSync(filePath, 'utf-8');
            const swaggerData = JSON.parse(fileContent);

            const tagMap: Record<string, string> = {
                'chat': 'Chat',
                'user': 'User',
                'lessons': 'Lessons',
                'payment': 'Payments',
                'vocabulary': 'Vocabulary',
                'voice': 'Voice',
                'audio': 'Audio',
                'alphabet': 'Alphabet',
                'syllabus': 'Syllabus',
                'webhook': 'Webhooks',
                'admin': 'Admin',
                'promo': 'Promo',
                'analytics': 'Analytics'
            };

            Object.keys(swaggerData.paths).forEach((pathKey) => {
                // Determine tag from path prefix (e.g. /api/chat/...)
                const match = pathKey.match(/^\/api\/([a-zA-Z0-9-]+)/);
                if (match && match[1]) {
                    const resource = match[1];
                    const tag = tagMap[resource] || (resource.charAt(0).toUpperCase() + resource.slice(1));

                    // Apply to all operations (get, post, delete, etc.)
                    const pathItem = swaggerData.paths[pathKey];
                    Object.keys(pathItem).forEach((method) => {
                        const operation = pathItem[method];
                        // If tags are missing, assign the inferred tag
                        if (!operation.tags || operation.tags.length === 0) {
                            operation.tags = [tag];
                        }
                    });
                }
            });

            fs.writeFileSync(filePath, JSON.stringify(swaggerData, null, 2));
            console.log('✅ Swagger Tags Auto-Injected!');
        }
    } catch (err) {
        console.error('Error in Swagger Post-Processing:', err);
    }
})();
