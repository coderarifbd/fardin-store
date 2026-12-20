import bcrypt from "bcryptjs";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/auth.config";
import { db } from "@/lib/db";
import {
  clearLoginAttempts,
  isLoginRateLimited,
  recordFailedLogin,
} from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validations/auth";

export class RateLimitError extends CredentialsSignin {
  code = "rate_limited";
}

export class InvalidCredentialsError extends CredentialsSignin {
  code = "invalid_credentials";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        phone: { label: "ফোন নম্বর", type: "text" },
        password: { label: "পাসওয়ার্ড", type: "password" },
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) {
          throw new InvalidCredentialsError();
        }

        const { phone, password } = parsed.data;

        const rateStatus = await isLoginRateLimited(phone);
        if (rateStatus.limited) {
          throw new RateLimitError();
        }

        const user = await db.user.findUnique({
          where: { phone },
          select: {
            id: true,
            name: true,
            passwordHash: true,
            role: true,
            isActive: true,
          },
        });

        if (!user || !user.isActive) {
          await recordFailedLogin(phone);
          throw new InvalidCredentialsError();
        }

        const passwordMatch = await bcrypt.compare(password, user.passwordHash);
        if (!passwordMatch) {
          await recordFailedLogin(phone);
          throw new InvalidCredentialsError();
        }

        await clearLoginAttempts(phone);

        return {
          id: user.id,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
});
