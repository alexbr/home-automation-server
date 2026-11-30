import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import settings from '../settings.js';
import logger from './logger.js';

const validRooms = settings.validRooms;
const defaultRoom = settings.defaultRoom === undefined ? '' : settings.defaultRoom;
const autoSaveRoomAndService = Boolean(
  settings.autoSaveRoomAndService ?? settings.autoSaveRoom ?? false
);
const defaultMusicService =
  settings.defaultMusicService !== undefined && settings.defaultMusicService !== ''
    ? settings.defaultMusicService
    : 'presets';

/** Resolved Sonos room and music service pair for an Alexa device. */
export interface RoomAndService {
  room: string | undefined;
  service: string | undefined;
}

interface CountRow extends RowDataPacket {
  c: number;
}

interface RoomServiceRow extends RowDataPacket {
  room: string;
  service: string;
}

/**
 * Persists and resolves per-Echo-device default Sonos room and music service settings in MySQL.
 * Falls back to configured defaults in `settings.json` when no MySQL pool is configured.
 */
class RoomServiceHelper {
  mysqlPool: Pool | undefined;

  /**
   * Creates a `RoomServiceHelper`, optionally accepting an injected `mysql2/promise` pool for testing.
   */
  constructor(pool?: Pool) {
    if (pool) {
      this.mysqlPool = pool;
      return;
    }

    this.mysqlPool = undefined;

    if (settings.db && settings.db.mysql) {
      const mysqlConf = settings.db.mysql;
      const printableConf = { ...mysqlConf, password: '*********' };
      logger.info('setting up mysql connection', printableConf);
      this.mysqlPool = mysql.createPool({
        host: mysqlConf.host,
        user: mysqlConf.user,
        password: mysqlConf.password,
        database: mysqlConf.database,
      });
    }
  }

  /** Closes the underlying MySQL connection pool, if active. */
  async close(): Promise<void> {
    if (this.mysqlPool) {
      await this.mysqlPool.end();
      this.mysqlPool = undefined;
    }
  }

  /**
   * Inserts or updates the saved Sonos room and/or music service for an Echo device.
   */
  async changeCurrent(
    deviceId: string | undefined,
    room?: string,
    service?: string
  ): Promise<RoomAndService> {
    const pool = this.mysqlPool;
    if (!pool || (isBlank(room) && isBlank(service))) {
      return { room, service };
    }

    let normalizedRoom = room;
    let normalizedService = isBlank(service) ? service : service.toLowerCase();

    try {
      const countQuery = 'select count(*) c from alexa_room_service where device_id = ?';
      logger.info(`running query '${countQuery}'`);
      const [rows] = await pool.query<CountRow[]>(countQuery, [deviceId]);
      logger.info(rows);

      let update: string;
      let values: unknown[];

      if (rows.length > 0 && rows[0].c > 0) {
        let updateExpression: string;
        if (!isBlank(normalizedRoom) && !isBlank(normalizedService)) {
          updateExpression = 'set room = ?, service = ?';
          values = [normalizedRoom, normalizedService];
        } else if (!isBlank(normalizedRoom)) {
          updateExpression = 'set room = ?';
          values = [normalizedRoom];
        } else {
          updateExpression = 'set service = ?';
          values = [normalizedService];
        }

        values.push(deviceId);
        update = `update alexa_room_service ${updateExpression} where device_id = ?`;
      } else {
        if (isBlank(normalizedRoom)) {
          normalizedRoom = defaultRoom;
        }
        if (isBlank(normalizedService)) {
          normalizedService = defaultMusicService;
        }

        values = [deviceId, normalizedRoom, normalizedService];
        update = 'insert into alexa_room_service (device_id, room, service) values(?, ?, ?)';
      }

      logger.info(`running update '${update}'`);
      await pool.query(update, values);
      logger.info('database updated successfully');
      return { room: normalizedRoom, service: normalizedService };
    } catch (err) {
      logger.error(err);
      throw 'An error occurred.';
    }
  }

  /**
   * Resolves the target Sonos room and music service for a voice request, validating explicit
   * room overrides against `settings.validRooms` and loading saved defaults from MySQL when omitted.
   */
  async loadRoomAndService(
    deviceId: string | undefined,
    room?: string
  ): Promise<RoomAndService> {
    let currentRoom = room;
    let service = '';

    // Find the room name in valid rooms - note this should exactly match,
    // including case, the sonos device name.
    if (!isBlank(currentRoom) && validRooms && validRooms.length > 0) {
      const foundRoom = findValidRoom(currentRoom);
      if (!foundRoom) {
        const message = `invalid room ${currentRoom}`;
        logger.error(message);
        throw message;
      }
      currentRoom = foundRoom;
    }

    const resolveDefaults = (): { room: string; service: string } => {
      if (isBlank(currentRoom)) {
        currentRoom = defaultRoom;
      }
      if (isBlank(service)) {
        service = defaultMusicService;
      }
      return { room: currentRoom, service };
    };

    const pool = this.mysqlPool;
    if (!deviceId || !pool) {
      const defaults = resolveDefaults();
      return { room: findValidRoom(defaults.room), service: defaults.service };
    }

    if (!isBlank(service) && !isBlank(currentRoom)) {
      return { room: findValidRoom(currentRoom), service };
    }

    const saved = await this.readOrInsertCurrent(pool, deviceId, currentRoom, service, resolveDefaults);
    return {
      service: isBlank(service) ? saved.service : service,
      room: isBlank(currentRoom) ? findValidRoom(saved.room) : findValidRoom(currentRoom),
    };
  }

  private async readOrInsertCurrent(
    pool: Pool,
    deviceId: string,
    room: string | undefined,
    service: string,
    resolveDefaults: () => { room: string; service: string }
  ): Promise<RoomAndService> {
    let currentRoom = room;
    let currentService = service;
    let newRoom: string | undefined;
    let newService: string | undefined;

    const query = 'select room, service from alexa_room_service where device_id = ?';
    let rows: RoomServiceRow[] = [];
    let queryFailed = false;

    try {
      const [result] = await pool.query<RoomServiceRow[]>(query, [deviceId]);
      rows = result;
    } catch (err) {
      logger.error(err);
      queryFailed = true;
    }

    if (queryFailed || !rows || rows.length === 0) {
      const defaults = resolveDefaults();
      const insertQuery = 'insert into alexa_room_service (device_id, room, service) values(?, ?, ?)';
      logger.info(`running update '${insertQuery}'`);
      try {
        await pool.query(insertQuery, [deviceId, defaults.room, defaults.service]);
        logger.info('database updated successfully');
        return defaults;
      } catch (err) {
        logger.error(err);
        throw 'An error occurred.';
      }
    }

    if (isBlank(currentRoom)) {
      currentRoom = rows[0].room;
    } else if (currentRoom !== rows[0].room) {
      newRoom = currentRoom;
    }

    if (isBlank(currentService)) {
      currentService = rows[0].service;
    } else if (currentService !== rows[0].service) {
      newService = currentService;
    }

    logger.info(
      `room=${currentRoom}, newRoom=${newRoom}, service=${currentService}, newService=${newService}`
    );

    if (isBlank(newRoom) && isBlank(newService)) {
      logger.info(`returning room=${currentRoom}, service=${currentService}`);
      return { room: currentRoom, service: currentService };
    }

    const targetRoom = isBlank(newRoom) ? currentRoom : newRoom;
    const targetService = isBlank(newService) ? currentService : newService;

    if (autoSaveRoomAndService) {
      logger.info(`changing to newRoom=${targetRoom}, newService=${targetService}`);
      return this.changeCurrent(deviceId, targetRoom, targetService);
    }

    return { room: targetRoom, service: targetService };
  }
}

function findValidRoom(room: string | undefined): string | undefined {
  if (!room) {
    return room;
  }
  if (!validRooms || validRooms.length === 0) {
    return room;
  }
  return validRooms.find((vr) => vr.toLowerCase() === room.toLowerCase());
}

function isBlank(value: string | undefined | null): value is undefined | null | '' {
  return value === undefined || value === null || value === '';
}

export default RoomServiceHelper;
