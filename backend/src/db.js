import { PrismaClient } from '@prisma/client';
import { databaseUrl } from './dbUrl.js';

export const prisma = new PrismaClient({ datasourceUrl: databaseUrl() });
