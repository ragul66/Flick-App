/**
 * WebSocket frames between the app and the backend's gateway (/ws/{user_id}, backend gateway.py).
 * Every frame is JSON: { type, data }.
 */
import type { Reaction, ServerMessage } from './messages';

interface Frame<T extends string, D> {
  type: T;
  data: D;
}

/* ------------------------------ app -> server ------------------------------ */

export interface SendMessageData {
  receiver_id: string;
  content: string;
  /** The phone's id for this message: a resend after reconnecting is stored only once */
  temp_msg_id?: string;
  reply_to?: unknown;
  metadata?: unknown;
}

export type ClientFrame =
  | Frame<'send_message' | 'chat_message', SendMessageData>
  | Frame<'message_starred', { message_id: string; starred: boolean }>
  | Frame<'message_pinned', { peer_id: string; pin: PinnedMessage | null; user_id: string; name: string }>
  | Frame<'typing_start' | 'typing_stop', { receiver_id: string }>
  | Frame<'ack_delivered', { message_id: string; sender_id?: string }>
  | Frame<'mark_read' | 'ack_read', { sender_id?: string; peer_id?: string; message_ids?: string[] }>
  | Frame<'query_presence', { user_id: string }>
  | Frame<'query_online_snapshot' | 'presence_online' | 'presence_offline' | 'app_active', Record<string, unknown>>
  | { type: 'ping'; data?: Record<string, unknown> }
  | Frame<'call_offer' | 'call_answer' | 'call_reject' | 'call_end' | 'call_ice_candidate' | 'call_audio_chunk', Record<string, unknown>>;

/* ------------------------------ server -> app ------------------------------ */

export interface AckSentData {
  temp_id: string;
  temp_msg_id: string;
  message_id: string;
  timestamp: string;
  status: string;
  group_id?: string;
  /** This send was a retry of a message the server already had */
  duplicate?: boolean;
}

export interface PresenceData {
  user_id: string;
  aliases?: string[];
  is_online: boolean;
  /** null: hidden by the person's privacy settings */
  last_seen: string | null;
  timestamp?: string;
}

/** The message pinned at the top of a chat */
export interface PinnedMessage {
  message_id: string;
  message: ServerMessage;
  pinned_by: string;
  pinned_by_name: string;
  pinned_at: string;
}

export type ServerFrame =
  | Frame<'chat_message' | 'message_sent_sync' | 'group_message', ServerMessage & { is_offline_replay?: boolean }>
  | Frame<'ack_sent', AckSentData>
  | Frame<'message_error', { temp_msg_id?: string | null; reason: string }>
  | Frame<'ack_delivered', { message_id: string; receiver_id?: string; delivered_at?: string }>
  | Frame<'ack_read' | 'read_sync', Record<string, unknown>>
  | Frame<'message_edited', { message_id: string; sender_id: string; receiver_id: string; content: string; is_edited: true }>
  | Frame<'message_deleted', { message_id: string; sender_id: string; receiver_id: string; for_me?: boolean }>
  | Frame<'message_reaction', { message_id: string; reactions: Reaction[] }>
  | Frame<'typing_start' | 'typing_stop' | 'group_typing', Record<string, unknown>>
  | Frame<'presence_update', PresenceData>
  | Frame<'online_users_snapshot', { online_user_ids: string[] }>
  | { type: 'pong'; timestamp?: string }
  | Frame<
      | 'incoming_call' | 'call_answered' | 'call_rejected' | 'call_ended' | 'call_claimed' | 'call_error'
      | 'call_log_updated' | 'status_update' | 'group_updated' | 'group_event' | 'group_receipt' | 'chat_archived' | 'chat_muted',
      Record<string, unknown>
    >;

export type ServerFrameType = ServerFrame['type'];
