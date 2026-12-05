import logger from './logger.js';
import type { HaEntitySummary, HaRawState } from '../routes/home-assistant.js';

export type HaWsEvent =
  | { type: 'connected' }
  | { type: 'resync' }
  | { type: 'state'; entity: HaEntitySummary }
  | { type: 'removed'; entity_id: string };

export interface WebSocketMessageEvent {
  data: unknown;
}

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: WebSocketMessageEvent) => void): void;
}

export interface HaWsBridgeOptions {
  getConfig: () => { baseUrl: string | null; token: string | null };
  isEntityAllowed: (entityId: string) => boolean;
  mapState: (raw: HaRawState) => HaEntitySummary;
  createWebSocket?: (url: string) => WebSocketLike;
  idleDisconnectMs?: number;
  reconnectBaseMs?: number;
}

const DEFAULT_IDLE_DISCONNECT_MS = 30000;
const DEFAULT_RECONNECT_BASE_MS = 1000;
const MAX_RECONNECT_MS = 15000;
const KEEPALIVE_PING_MS = 30000;

/**
 * Converts a Home Assistant HTTP(S) base URL to its `/api/websocket` WS(S) URL.
 */
export function toWebSocketUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (normalized.startsWith('https://')) {
    return `wss://${normalized.slice('https://'.length)}/api/websocket`;
  }
  if (normalized.startsWith('http://')) {
    return `ws://${normalized.slice('http://'.length)}/api/websocket`;
  }
  return `ws://${normalized}/api/websocket`;
}

/**
 * Maintains a single shared WebSocket connection to Home Assistant and fans out
 * filtered `state_changed` events to subscribed browser SSE clients.
 */
export class HaWebSocketBridge {
  private readonly getConfig: HaWsBridgeOptions['getConfig'];
  private readonly isEntityAllowed: HaWsBridgeOptions['isEntityAllowed'];
  private readonly mapState: HaWsBridgeOptions['mapState'];
  private readonly createWebSocket: (url: string) => WebSocketLike;
  private readonly idleDisconnectMs: number;
  private readonly reconnectBaseMs: number;

  private readonly listeners = new Set<(event: HaWsEvent) => void>();
  private ws: WebSocketLike | null = null;
  private connected = false;
  private authFailed = false;
  private hasConnectedOnce = false;
  private closed = false;
  private reconnectAttempts = 0;
  private nextMsgId = 1;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: HaWsBridgeOptions) {
    this.getConfig = options.getConfig;
    this.isEntityAllowed = options.isEntityAllowed;
    this.mapState = options.mapState;
    this.createWebSocket =
      options.createWebSocket ??
      ((url: string) => new globalThis.WebSocket(url) as unknown as WebSocketLike);
    this.idleDisconnectMs = options.idleDisconnectMs ?? DEFAULT_IDLE_DISCONNECT_MS;
    this.reconnectBaseMs = options.reconnectBaseMs ?? DEFAULT_RECONNECT_BASE_MS;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public subscribe(listener: (event: HaWsEvent) => void): () => void {
    this.closed = false;
    this.listeners.add(listener);

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    this.ensureConnected();

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && !this.idleTimer && !this.closed) {
        this.idleTimer = setTimeout(() => {
          this.idleTimer = null;
          if (this.listeners.size === 0) {
            this.disconnectSocket();
          }
        }, this.idleDisconnectMs);
        this.idleTimer.unref?.();
      }
    };
  }

  public close(): void {
    this.closed = true;
    this.listeners.clear();
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.disconnectSocket();
  }

  private ensureConnected(): void {
    if (this.closed || this.authFailed || this.ws || this.reconnectTimer) {
      return;
    }
    this.connect();
  }

  private disconnectSocket(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.connected = false;
    const activeWs = this.ws;
    this.ws = null;
    if (activeWs) {
      try {
        activeWs.close();
      } catch {
        // Ignore socket close errors
      }
    }
  }

  private broadcast(event: HaWsEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        logger.error('HA WS listener error', { err });
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.authFailed || this.listeners.size === 0 || this.reconnectTimer) {
      return;
    }
    const delay = Math.min(
      MAX_RECONNECT_MS,
      this.reconnectBaseMs * Math.pow(2, this.reconnectAttempts)
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed && !this.authFailed && this.listeners.size > 0) {
        this.connect();
      }
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private connect(): void {
    const { baseUrl, token } = this.getConfig();
    if (!baseUrl || !token) {
      return;
    }

    const wsUrl = toWebSocketUrl(baseUrl);
    let socket: WebSocketLike;
    try {
      socket = this.createWebSocket(wsUrl);
    } catch (err) {
      logger.error('Failed to open Home Assistant WebSocket', { wsUrl, err });
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.addEventListener('message', (evt: WebSocketMessageEvent) => {
      if (this.ws !== socket) {
        return;
      }
      let msg: Record<string, unknown>;
      try {
        const rawText = typeof evt.data === 'string' ? evt.data : String(evt.data ?? '');
        const parsed = JSON.parse(rawText) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return;
        }
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = msg.type;
      if (msgType === 'auth_required') {
        socket.send(JSON.stringify({ type: 'auth', access_token: token }));
        return;
      }

      if (msgType === 'auth_ok') {
        this.connected = true;
        this.reconnectAttempts = 0;
        const wasReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;

        const subId = this.nextMsgId++;
        socket.send(
          JSON.stringify({
            id: subId,
            type: 'subscribe_events',
            event_type: 'state_changed',
          })
        );

        if (this.pingTimer) {
          clearInterval(this.pingTimer);
        }
        this.pingTimer = setInterval(() => {
          if (this.ws === socket && this.connected) {
            try {
              socket.send(JSON.stringify({ id: this.nextMsgId++, type: 'ping' }));
            } catch {
              // Close handler triggers reconnect
            }
          }
        }, KEEPALIVE_PING_MS);
        this.pingTimer.unref?.();

        this.broadcast({ type: 'connected' });
        if (wasReconnect) {
          this.broadcast({ type: 'resync' });
        }
        return;
      }

      if (msgType === 'auth_invalid') {
        logger.error('Home Assistant WebSocket authentication failed');
        this.authFailed = true;
        this.disconnectSocket();
        return;
      }

      if (msgType === 'event') {
        const eventBody = msg.event as Record<string, unknown> | undefined;
        if (!eventBody || eventBody.event_type !== 'state_changed') {
          return;
        }
        const data = eventBody.data as Record<string, unknown> | undefined;
        if (!data || typeof data.entity_id !== 'string') {
          return;
        }
        const entityId = data.entity_id;
        if (!this.isEntityAllowed(entityId)) {
          return;
        }

        const newState = data.new_state as HaRawState | null | undefined;
        if (newState === null) {
          this.broadcast({ type: 'removed', entity_id: entityId });
          return;
        }
        if (newState && typeof newState === 'object' && typeof newState.entity_id === 'string') {
          this.broadcast({ type: 'state', entity: this.mapState(newState) });
        }
      }
    });

    const handleDisconnect = () => {
      if (this.ws !== socket) {
        return;
      }
      this.disconnectSocket();
      this.scheduleReconnect();
    };

    socket.addEventListener('close', handleDisconnect);
    socket.addEventListener('error', handleDisconnect);
  }
}

export default HaWebSocketBridge;
