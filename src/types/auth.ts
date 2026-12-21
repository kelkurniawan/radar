export interface ProfilePlace {
  label: string;
  lat: number;
  lng: number;
}

/** Public user shape returned by every auth endpoint. Never includes passwordHash. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  homeArea: string;
  /** Personalisation: the place the user calls home, when they shared it. */
  home?: ProfilePlace | null;
  /** Personalisation: the place the user commutes to, when they shared it. */
  work?: ProfilePlace | null;
  /** Alert radius in kilometres around home and work. */
  alertRadiusKm?: number;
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
