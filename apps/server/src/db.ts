import { PrismaClient, type Prisma } from '@prisma/client';

export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export type TxClient = Prisma.TransactionClient;
export type DbClient = PrismaClient | Prisma.TransactionClient;
export { Prisma };
