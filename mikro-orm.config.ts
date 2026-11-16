import { defineConfig } from '@mikro-orm/postgresql';
import { Migrator } from '@mikro-orm/migrations';

export default defineConfig({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER || 'wagering_user',
  password: process.env.DB_PASSWORD || 'wagering_password',
  dbName: process.env.DB_NAME || 'wagering_db',
  entities: ['./dist/src/infrastructure/persistence/entities/*.js'],
  entitiesTs: ['./src/infrastructure/persistence/entities/*.ts'],
  extensions: [Migrator],
  migrations: {
    path: './dist/src/infrastructure/persistence/migrations',
    pathTs: './src/infrastructure/persistence/migrations',
  },
  debug: process.env.NODE_ENV !== 'production',
});

