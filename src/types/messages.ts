/**
 * Message shapes shared by the API, the socket, local storage and the chat screen.
 *
 * ServerMessage: what the backend sends (Message.to_dict() / GroupMessage.to_dict() in the
 * backend's models.py). ChatMessage: the shape the chat screen renders and local storage keeps
 * (parseCloudMessage in ChatDetailScreen turns one into the other).
 */

/** Delivery state as the server spells it. */
export type ServerStatus = 'SENT' | 'DELIVERED' | 'READ' | string;

export interface Reaction {
  emoji: string;
  user_id: string;
  [key: string]: unknown;
}

/** Photo / voice-note / other attachment details carried with a message. */
export interface MessageMetadata {
  type?: 'image' | 'video' | 'audio' | 'document' | string;
  /** null once a view-once photo / video has been opened (its file is deleted) */
  media_url?: string | null;
  uri?: string | null;
  duration?: string | number | null;
  seconds?: number;
  /** View once: the receiver can open it one time; `opened` after that (for both people) */
  view_once?: boolean;
  opened?: boolean;
  [key: string]: unknown;
}

export interface ReplyRef {
  id?: string;
  text?: string;
  sender?: string;
  [key: string]: unknown;
}

/** One message as the backend returns it (history pages, chat_message frames, send answers). */
export interface ServerMessage {
  id: string;
  message_id: string;
  sender_id: string;
  receiver_id?: string;
  group_id?: string;
  content: string;
  reply_to: ReplyRef | null;
  metadata: MessageMetadata | string | null;
  /** ISO 8601, UTC */
  timestamp: string;
  status: ServerStatus;
  is_edited: boolean;
  delivered_at?: string | null;
  read_at?: string | null;
  client_msg_id?: string | null;
  reactions?: Reaction[];
  /** Group messages: 'text' or 'system' (joined / left / renamed ...) */
  kind?: 'text' | 'system';
  sender_name?: string;
  sender_color?: string;
  sender_avatar_url?: string | null;
}

/** States of a message on the phone: the server's (lower-cased) plus the outbox's. */
export type ChatStatus = 'sending' | 'queued' | 'failed' | 'sent' | 'delivered' | 'read' | string;

/** One message as the chat screen renders it and local storage keeps it. */
export interface ChatMessage {
  id: string;
  text: string;
  /** Milliseconds since 1970 (UTC). Missing only on very old cached entries. */
  ts?: number;
  time?: string;
  sender: 'me' | 'them' | 'system';
  status: ChatStatus;
  metadata?: MessageMetadata | null;
  reply_to?: ReplyRef | null;
  is_edited?: boolean;
  reactions?: Reaction[];
  /** The id this phone gave the message while sending it */
  clientMsgId?: string;
  /** Key the list draws the bubble under, kept when the server copy replaces the local one */
  localKey?: string;
  senderId?: string;
  senderName?: string;
  senderColor?: string;
  senderAvatarUrl?: string | null;
  [key: string]: unknown;
}
