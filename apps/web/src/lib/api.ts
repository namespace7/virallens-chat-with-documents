const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(
  /\/$/,
  "",
);

export type AuthUser = {
  id: string;
  email: string;
};

export type VersionStatus =
  | "UPLOADED"
  | "PROCESSING"
  | "READY"
  | "FAILED"
  | "ARCHIVED";

export type Document = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  currentVersion: DocumentVersion | null;
  latestVersion: DocumentVersion | null;
};

type DocumentVersion = {
  id: string;
  versionNumber: number;
  sizeBytes: string;
  status: VersionStatus;
};

export type UploadResponse = {
  documentId: string;
  versionId: string;
  status: VersionStatus;
  versionNumber: number;
};

export type Citation = {
  page: number;
  excerpt: string;
};

export type ChatResponse = {
  answer: string;
  citations: Citation[];
  abstained: boolean;
};

type ApiErrorPayload = {
  error?: string;
};

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...init.headers,
    },
  });

  const bodyText = await response.text();
  let body: unknown = null;
  if (bodyText) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body
        ? (body as ApiErrorPayload).error
        : undefined;
    throw new ApiError(message || "The request could not be completed.", response.status);
  }

  return body as T;
}

export function getCurrentUser(): Promise<{ user: AuthUser }> {
  return request<{ user: AuthUser }>("/auth/me");
}

export function signup(email: string, password: string): Promise<{ user: AuthUser }> {
  return request<{ user: AuthUser }>("/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function login(email: string, password: string): Promise<{ user: AuthUser }> {
  return request<{ user: AuthUser }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function logout(): Promise<void> {
  return request<void>("/auth/logout", { method: "POST" });
}

export async function getDocuments(): Promise<Document[]> {
  const response = await request<{ documents: Document[] }>("/documents");
  return response.documents;
}

export function uploadDocument(file: File): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file);

  return request<UploadResponse>("/documents", {
    method: "POST",
    body: formData,
  });
}


export function deleteDocument(documentId: string): Promise<void> {
  return request<void>(`/documents/${documentId}`, { method: "DELETE" });
}

export function chatWithDocument(
  documentId: string,
  question: string,
): Promise<ChatResponse> {
  return request<ChatResponse>(`/documents/${documentId}/chat`, {
    method: "POST",
    body: JSON.stringify({ question }),
  });
}
