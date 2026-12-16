/** Public user shape returned by every auth / co-ride endpoint. Never includes passwordHash. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  homeArea: string;
  createdAt: string;
}

export interface ServiceErrorBody {
  error: {
    code: string;
    message: string;
    field?: string;
  };
}

export interface AuthUserResponse {
  user: PublicUser;
}
