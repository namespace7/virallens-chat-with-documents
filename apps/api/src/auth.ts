import crypto from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "./db";

const SESSION_COOKIE = "virallens_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type AuthUser = {
  id: string;
  email: string;
};

export const signupSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(128),
});

export const loginSchema = signupSchema;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function setSessionCookie(response: Response, token: string): void {
  response.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
}

function clearSessionCookie(response: Response): void {
  response.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
}

function readSessionToken(request: Request): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) {
    return null;
  }

  for (const cookie of cookieHeader.split(";")) {
    const [name, ...valueParts] = cookie.trim().split("=");
    if (name === SESSION_COOKIE) {
      return valueParts.join("=") || null;
    }
  }

  return null;
}

async function createSession(user: AuthUser, response: Response): Promise<void> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt,
    },
  });

  setSessionCookie(response, token);
}

export async function getAuthUser(request: Request): Promise<AuthUser | null> {
  const token = readSessionToken(request);
  if (!token) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: { select: { id: true, email: true } } },
  });

  if (!session) {
    return null;
  }

  if (session.expiresAt <= new Date()) {
    await prisma.session.delete({ where: { id: session.id } });
    return null;
  }

  return session.user;
}

export const requireAuth: RequestHandler = async (request, response, next) => {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }

    request.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
};

export async function signup(
  email: string,
  password: string,
  response: Response,
): Promise<AuthUser> {
  const normalizedEmail = normalizeEmail(email);
  const passwordHash = await bcrypt.hash(password, 12);

  const user = await prisma.user.create({
    data: { email: normalizedEmail, passwordHash },
    select: { id: true, email: true },
  });

  await createSession(user, response);
  return user;
}

export async function login(
  email: string,
  password: string,
  response: Response,
): Promise<AuthUser | null> {
  const userRecord = await prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
  });

  if (!userRecord || !(await bcrypt.compare(password, userRecord.passwordHash))) {
    return null;
  }

  const user = { id: userRecord.id, email: userRecord.email };
  await createSession(user, response);
  return user;
}

export async function logout(request: Request, response: Response): Promise<void> {
  const token = readSessionToken(request);
  if (token) {
    await prisma.session.deleteMany({
      where: { tokenHash: hashSessionToken(token) },
    });
  }

  clearSessionCookie(response);
}
