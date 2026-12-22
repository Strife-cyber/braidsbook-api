import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import bcrypt from 'bcryptjs';

// Passwords imported from the old backend. They are hashed again at the next sign-in.
const isBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

@Injectable()
export class PasswordService {
  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  verify(hash: string, password: string): Promise<boolean> {
    const check = isBcrypt(hash) ? bcrypt.compare(password, hash) : argon2.verify(hash, password);
    return check.catch(() => false);
  }

  isOutdated(hash: string): boolean {
    return isBcrypt(hash);
  }
}
