import type { Business, BusinessMember } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        name: string;
        isPlatformAdmin: boolean;
        language: string;
      };
      membership?: BusinessMember;
      business?: Business;
    }
  }
}

export {};
