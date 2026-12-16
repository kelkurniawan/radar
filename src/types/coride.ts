import type { PublicUser } from "@/types/auth";

export type CoRidePostStatus = "open" | "full";
export type CoRideRequestStatus = "pending" | "accepted" | "declined";

/** Public summary of a user attached to a post or request. Never contains email or exact address. */
export interface CoRidePersonSummary {
  id: string;
  name: string;
  homeArea: string;
}

/** A post as shown in the browse list. Exact pickup/dropoff exist ONLY when the viewer's request was accepted. */
export interface CoRideBrowsePost {
  id: string;
  author: CoRidePersonSummary;
  originId: string;
  originArea: string;
  destinationId: string;
  destinationArea: string;
  departureTime: string;
  seatsAvailable: number;
  status: CoRidePostStatus;
  notes: string;
  createdAt: string;
  viewerRequestStatus: CoRideRequestStatus | null;
  canRequest: boolean;
  isOwner: false;
  exactPickup?: string;
  exactDropoff?: string;
}

/** A request as shown to the author of the post it belongs to. */
export interface CoRideIncomingRequest {
  id: string;
  requester: CoRidePersonSummary;
  status: CoRideRequestStatus;
  message: string;
  createdAt: string;
  respondedAt: string | null;
}

/** A post as shown to its own author (always includes the private exact fields and incoming requests). */
export interface CoRideOwnerPost {
  id: string;
  originId: string;
  originArea: string;
  destinationId: string;
  destinationArea: string;
  departureTime: string;
  seatsAvailable: number;
  status: CoRidePostStatus;
  notes: string;
  createdAt: string;
  exactPickup: string;
  exactDropoff: string;
  isOwner: true;
  requests: CoRideIncomingRequest[];
}

export interface CoRideRequestPostSummary {
  postId: string;
  authorName: string;
  originArea: string;
  destinationArea: string;
  departureTime: string;
  status: CoRidePostStatus;
}

/** A request sent by the viewer. Exact fields exist ONLY while the request is accepted. */
export interface CoRideMyRequest {
  id: string;
  postId: string;
  status: CoRideRequestStatus;
  message: string;
  createdAt: string;
  respondedAt: string | null;
  post: CoRideRequestPostSummary;
  exactPickup?: string;
  exactDropoff?: string;
}

/** Confirmation returned to the requester when a request is created (never includes exact fields). */
export interface CoRideSentRequest {
  id: string;
  postId: string;
  requesterId: string;
  status: CoRideRequestStatus;
  message: string;
  createdAt: string;
  respondedAt: string | null;
}

export interface CoRideListResponse {
  posts: CoRideBrowsePost[];
  myPosts: CoRideOwnerPost[];
  myRequests: CoRideMyRequest[];
}

export interface CoRideCreateResponse {
  post: CoRideOwnerPost;
}

export interface CoRideRequestCreateResponse {
  request: CoRideSentRequest;
}

export interface CoRideRespondResponse {
  request: CoRideIncomingRequest;
  post: CoRideOwnerPost;
}

export interface CoRideSessionProps {
  user: PublicUser;
}
