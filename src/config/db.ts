import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const connectDB = async (): Promise<void> => {
    try {
        // Log current environment for debugging
        console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);

        let dbName = process.env.DB_NAME;

        // Auto-select DB name based on environment if not explicitly set
        if (!dbName) {
            if (process.env.NODE_ENV === 'production') {
                dbName = 'langos_prod';
            } else if (process.env.NODE_ENV === 'test') {
                dbName = 'langos_test';
            } else {
                dbName = 'langos_dev';
            }
        }

        const conn = await mongoose.connect(process.env.MONGO_URI || '', {
            dbName: dbName
        });

        console.log(`MongoDB Connected: ${conn.connection.host}`);
        console.log(`Target Database: ${conn.connection.name}`); // Log actual DB name
    } catch (error) {
        console.error(`Error: ${(error as Error).message}`);
        process.exit(1);
    }
};

export default connectDB;
