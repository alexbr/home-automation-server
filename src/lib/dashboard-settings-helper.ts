import mysql, { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import settings from '../settings.js';
import { DashboardWidgetPref } from '../types/index.js';
import logger from './logger.js';

const DEVICE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const HA_ENTITY_ID_REGEX = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,128}$/;

export interface DeviceDashboardPrefs {
  widgets?: DashboardWidgetPref[];
  selectedRoom?: string;
  deviceName?: string;
  haPinnedEntities?: string[];
  haControlOrder?: string[];
  sonosFavoriteOrder?: string[];
  haHiddenSensors?: string[];
  haSensorOrder?: string[];
  updatedAt?: string;
}

function sanitizeUniqueStrings(
  raw: unknown,
  maxLen: number,
  pattern?: RegExp
): string[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed || (pattern && !pattern.test(trimmed)) || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function sanitizeEntityIds(raw: unknown): string[] | undefined {
  return sanitizeUniqueStrings(raw, 193, HA_ENTITY_ID_REGEX);
}

function sanitizeStringList(raw: unknown, maxLen = 200): string[] | undefined {
  return sanitizeUniqueStrings(raw, maxLen);
}

interface DeviceSettingsRow extends RowDataPacket {
  device_id: string;
  device_name: string | null;
  settings_json: string;
  updated_at: Date | string | null;
}

/**
 * Validates that a device identifier contains only safe characters and bounded length.
 */
export function isValidDeviceId(deviceId: unknown): deviceId is string {
  return typeof deviceId === 'string' && DEVICE_ID_REGEX.test(deviceId);
}

/**
 * Persists per-device dashboard UI preferences in MySQL when configured.
 */
export class DashboardSettingsHelper {
  private pool: Pool | null = null;
  private ensureTablePromise: Promise<void> | null = null;

  constructor(pool?: Pool) {
    if (pool) {
      this.pool = pool;
      return;
    }

    const mysqlConf = settings.db?.mysql;
    if (mysqlConf) {
      logger.info('creating DashboardSettingsHelper mysql pool', {
        ...mysqlConf,
        password: mysqlConf.password ? '*********' : undefined,
      });
      this.pool = mysql.createPool({
        ...(mysqlConf.host ? { host: mysqlConf.host } : { socketPath: mysqlConf.socket }),
        user: mysqlConf.user,
        password: mysqlConf.password,
        database: mysqlConf.database,
      });
    }
  }

  /**
   * Returns true if a MySQL connection pool is configured and ready for queries.
   */
  public isAvailable(): boolean {
    return this.pool !== null;
  }

  /**
   * Lazily creates the `dashboard_device_settings` table if it does not yet exist.
   */
  public async ensureTable(): Promise<void> {
    if (!this.pool) {
      return;
    }
    if (!this.ensureTablePromise) {
      const pool = this.pool;
      this.ensureTablePromise = pool
        .query(
          `CREATE TABLE IF NOT EXISTS dashboard_device_settings (
            device_id VARCHAR(128) NOT NULL PRIMARY KEY,
            device_name VARCHAR(255) NULL,
            settings_json TEXT NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
          )`
        )
        .then(() => undefined)
        .catch((err: unknown) => {
          this.ensureTablePromise = null;
          throw err;
        });
    }
    await this.ensureTablePromise;
  }

  /**
   * Loads saved dashboard preferences for a device, or null if none exist.
   */
  public async getDevicePrefs(deviceId: string): Promise<DeviceDashboardPrefs | null> {
    if (!this.pool) {
      return null;
    }
    if (!isValidDeviceId(deviceId)) {
      throw new Error('Invalid device ID');
    }

    await this.ensureTable();
    const [rows] = await this.pool.query<DeviceSettingsRow[]>(
      'SELECT device_id, device_name, settings_json, updated_at FROM dashboard_device_settings WHERE device_id = ? LIMIT 1',
      [deviceId]
    );

    if (!rows || rows.length === 0) {
      return null;
    }

    const row = rows[0];
    let parsed: Record<string, unknown> = {};
    if (row.settings_json) {
      const raw = JSON.parse(row.settings_json) as unknown;
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      }
    }

    const prefs: DeviceDashboardPrefs = {};
    if (Array.isArray(parsed.widgets)) {
      prefs.widgets = parsed.widgets.filter(
        (item): item is DashboardWidgetPref =>
          Boolean(item) && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
      );
    }
    if (Array.isArray(parsed.haPinnedEntities)) {
      prefs.haPinnedEntities = sanitizeEntityIds(parsed.haPinnedEntities);
    }
    if (Array.isArray(parsed.haControlOrder)) {
      prefs.haControlOrder = sanitizeEntityIds(parsed.haControlOrder);
    }
    if (Array.isArray(parsed.sonosFavoriteOrder)) {
      prefs.sonosFavoriteOrder = sanitizeStringList(parsed.sonosFavoriteOrder);
    }
    if (Array.isArray(parsed.haHiddenSensors)) {
      prefs.haHiddenSensors = sanitizeEntityIds(parsed.haHiddenSensors);
    }
    if (Array.isArray(parsed.haSensorOrder)) {
      prefs.haSensorOrder = sanitizeEntityIds(parsed.haSensorOrder);
    }
    if (typeof parsed.selectedRoom === 'string' && parsed.selectedRoom.trim()) {
      prefs.selectedRoom = parsed.selectedRoom;
    }
    if (typeof row.device_name === 'string' && row.device_name.trim()) {
      prefs.deviceName = row.device_name;
    } else if (typeof parsed.deviceName === 'string' && parsed.deviceName.trim()) {
      prefs.deviceName = parsed.deviceName;
    }
    if (row.updated_at instanceof Date) {
      prefs.updatedAt = row.updated_at.toISOString();
    } else if (typeof row.updated_at === 'string' && row.updated_at.trim()) {
      prefs.updatedAt = row.updated_at;
    }

    return prefs;
  }

  /**
   * Upserts dashboard preferences for a device and returns the persisted payload.
   */
  public async saveDevicePrefs(
    deviceId: string,
    prefs: DeviceDashboardPrefs
  ): Promise<DeviceDashboardPrefs> {
    if (!this.pool) {
      throw new Error('MySQL is not configured for dashboard device settings');
    }
    if (!isValidDeviceId(deviceId)) {
      throw new Error('Invalid device ID');
    }

    await this.ensureTable();

    const sanitized: DeviceDashboardPrefs = {};
    if (Array.isArray(prefs.widgets)) {
      sanitized.widgets = prefs.widgets.map((w) => ({
        id: w.id,
        enabled: w.enabled !== false,
        wide: Boolean(w.wide),
      }));
    }
    if (typeof prefs.selectedRoom === 'string' && prefs.selectedRoom.trim()) {
      sanitized.selectedRoom = prefs.selectedRoom.trim().slice(0, 128);
    }
    const cleanDeviceName =
      typeof prefs.deviceName === 'string' && prefs.deviceName.trim()
        ? prefs.deviceName.trim().slice(0, 255)
        : undefined;
    if (cleanDeviceName) {
      sanitized.deviceName = cleanDeviceName;
    }
    if (Array.isArray(prefs.haPinnedEntities)) {
      sanitized.haPinnedEntities = sanitizeEntityIds(prefs.haPinnedEntities);
    }
    if (Array.isArray(prefs.haControlOrder)) {
      sanitized.haControlOrder = sanitizeEntityIds(prefs.haControlOrder);
    }
    if (Array.isArray(prefs.sonosFavoriteOrder)) {
      sanitized.sonosFavoriteOrder = sanitizeStringList(prefs.sonosFavoriteOrder);
    }
    if (Array.isArray(prefs.haHiddenSensors)) {
      sanitized.haHiddenSensors = sanitizeEntityIds(prefs.haHiddenSensors);
    }
    if (Array.isArray(prefs.haSensorOrder)) {
      sanitized.haSensorOrder = sanitizeEntityIds(prefs.haSensorOrder);
    }

    const settingsJson = JSON.stringify(sanitized);
    await this.pool.query<ResultSetHeader>(
      `INSERT INTO dashboard_device_settings (device_id, device_name, settings_json)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         device_name = VALUES(device_name),
         settings_json = VALUES(settings_json)`,
      [deviceId, cleanDeviceName ?? null, settingsJson]
    );

    return {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Deletes saved dashboard preferences for a device. Returns true if a row existed.
   */
  public async deleteDevicePrefs(deviceId: string): Promise<boolean> {
    if (!this.pool) {
      return false;
    }
    if (!isValidDeviceId(deviceId)) {
      throw new Error('Invalid device ID');
    }

    await this.ensureTable();
    const [result] = await this.pool.query<ResultSetHeader>(
      'DELETE FROM dashboard_device_settings WHERE device_id = ?',
      [deviceId]
    );
    return (result?.affectedRows ?? 0) > 0;
  }

  /**
   * Closes the MySQL pool if one was opened by this helper.
   */
  public async close(): Promise<void> {
    if (this.pool) {
      try {
        await this.pool.end();
      } catch (err) {
        logger.error('Failed to close DashboardSettingsHelper mysql pool', { err });
      }
      this.pool = null;
      this.ensureTablePromise = null;
    }
  }
}

export default DashboardSettingsHelper;
