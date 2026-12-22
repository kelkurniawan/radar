export interface ProfilePlace {
  label: string;
  lat: number;
  lng: number;
}

/** Public user shape returned by every auth endpoint. Never includes passwordHash. */
export interface PublicUser {
  id: string;
  /** Unique human-readable account ID ("RDR-7K2M9Q"). */
  userCode?: string;
  name: string;
  email: string;
  /** Indonesian mobile number in +628… form, when shared. */
  phone?: string | null;
  /** Birth date (YYYY-MM-DD), when shared. */
  birthDate?: string | null;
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
