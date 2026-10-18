export class DomainError extends Error {
  constructor(
    public code: string,
    /** Egyptian-Arabic message safe to show to a child */
    public messageAr: string,
  ) {
    super(`${code}: ${messageAr}`);
    this.name = "DomainError";
  }
}

export interface Issue {
  code: string;
  message: string;
}

export function issue(code: string, message: string): Issue {
  return { code, message };
}
