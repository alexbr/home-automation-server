import _ from 'lodash';
import mysql from 'mysql2';
import type { Pool, RowDataPacket } from 'mysql2';
import settings from '../settings.js';
import logger from './logger.js';

const validRooms = settings.validRooms;
const defaultRoom = settings.defaultRoom === undefined ? '' : settings.defaultRoom;
const autoSaveRoomAndService = settings.autoSaveRoomAndService === undefined
  ? false
  : Boolean(settings.autoSaveRoom);
const defaultMusicService = settings.defaultMusicService !== undefined
  && settings.defaultMusicService !== ''
  ? settings.defaultMusicService
  : 'presets';

export interface RoomAndService {
  room: string | undefined;
  service: string | undefined;
}

class RoomServiceHelper {
  mysqlPool: Pool | undefined;

  constructor() {
    this.mysqlPool = undefined;

    if (settings.db && settings.db.mysql) {
      const mysqlConf = settings.db.mysql;
      const printableConf = _.clone(mysqlConf);
      printableConf.password = '*********';
      logger.info('setting up mysql connection', printableConf);
      this.mysqlPool = mysql.createPool({
        host: mysqlConf.host,
        user: mysqlConf.user,
        password: mysqlConf.password,
        database: mysqlConf.database,
      });
    }
  }

  changeCurrent(deviceId: string | undefined, room?: string, service?: string): Promise<RoomAndService> {
    const pool = this.mysqlPool;
    return new Promise((resolve, reject) => {
      if (pool) {
        if (isBlank(room) && isBlank(service)) {
          return resolve({ room, service });
        }

        let normalizedRoom = room;
        let normalizedService = service;
        if (!isBlank(normalizedService)) {
          normalizedService = normalizedService.toLowerCase();
        }

        pool.getConnection((connErr, conn) => {
          if (connErr) {
            logger.error(connErr);
            return reject('An error occurred.');
          }

          const query = 'select count(*) c from alexa_room_service where device_id = ?';
          logger.info(`running query '${query}'`);
          conn.query<RowDataPacket[]>(query, [deviceId], (queryErr, res) => {
            logger.info(res);

            if (queryErr) {
              conn.release();
              logger.error(queryErr);
              reject('An error occurred.');
              return;
            }

            let update: string;
            let values: unknown[];

            if (res.length > 0 && res[0].c > 0) {
              let updateExpression = '';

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

            conn.query(update, values, (updateErr) => {
              conn.release();

              if (updateErr) {
                logger.error(updateErr);
                reject('An error occurred.');
              } else {
                logger.info('database updated successfully');
                resolve({ room: normalizedRoom, service: normalizedService });
              }
            });
          });
        });
      } else {
        resolve({ room, service });
      }
    });
  }

  loadRoomAndService(deviceId: string | undefined, room?: string): Promise<RoomAndService> {
    const self = this;
    let currentRoom = room;
    let service = '';

    // Find the room name in valid rooms - note this should exactly match,
    // including case, the sonos device name.
    if (!isBlank(currentRoom) && validRooms && validRooms.length > 0) {
      const foundRoom = findValidRoom(currentRoom);
      if (!foundRoom) {
        const message = `invalid room ${currentRoom}`;
        logger.error(message);
        return Promise.reject(message);
      }

      currentRoom = foundRoom;
    }

    function checkDefaults(): { room: string; service: string } {
      if (isBlank(currentRoom)) {
        currentRoom = defaultRoom;
      }

      if (isBlank(service)) {
        service = defaultMusicService;
      }

      return { room: currentRoom, service };
    }

    function addCurrent(): Promise<RoomAndService> {
      return new Promise((resolve, reject) => {
        const defaults = checkDefaults();
        const pool = self.mysqlPool;
        if (!pool) {
          return resolve(defaults);
        }

        pool.getConnection((connErr, conn) => {
          if (connErr) {
            return reject(connErr);
          }

          const values = [deviceId, defaults.room, defaults.service];
          const query = 'insert into alexa_room_service (device_id, room, service) values(?, ?, ?)';

          logger.info(`running update '${query}'`);

          conn.query(query, values, (insertErr) => {
            conn.release();

            if (insertErr) {
              logger.error(insertErr);
              reject('An error occurred.');
            } else {
              logger.info('database updated successfully');
              resolve(defaults);
            }
          });
        });
      });
    }

    function readCurrent(): Promise<RoomAndService> {
      let newRoom: string | undefined;
      let newService: string | undefined;

      return new Promise((resolve, reject) => {
        const pool = self.mysqlPool;
        if (!pool) {
          return resolve(checkDefaults());
        }

        pool.getConnection((connErr, conn) => {
          if (connErr) {
            return reject(connErr);
          }

          const query = 'select room, service from alexa_room_service where device_id = ?';

          conn.query<RowDataPacket[]>(query, [deviceId], (queryErr, res) => {
            conn.release();

            // Autosave the input room and service if there is none saved
            if (queryErr || !res || res.length === 0) {
              return resolve(addCurrent());
            }

            if (isBlank(currentRoom)) {
              currentRoom = res[0].room;
            } else if (currentRoom !== res[0].room) {
              newRoom = currentRoom;
            }

            if (isBlank(service)) {
              service = res[0].service;
            } else if (service !== res[0].service) {
              newService = service;
            }

            logger.info(`room=${currentRoom}, newRoom=${newRoom}, service=${service}, newService=${newService}`);

            if (isBlank(newRoom) && isBlank(newService)) {
              logger.info(`returning room=${currentRoom}, service=${service}`);
              resolve({ room: currentRoom, service });
            } else {
              if (isBlank(newRoom)) {
                newRoom = currentRoom;
              }

              if (isBlank(newService)) {
                newService = service;
              }

              if (autoSaveRoomAndService) {
                logger.info(`changing to newRoom=${newRoom}, newService=${newService}`);
                resolve(self.changeCurrent(deviceId, newRoom, newService));
              } else {
                resolve({ room: newRoom, service: newService });
              }
            }
          });
        });
      });
    }

    return new Promise((resolve, reject) => {
      if (deviceId && self.mysqlPool) {
        if (isBlank(service) || isBlank(currentRoom)) {
          readCurrent()
            .then((res) => {
              const resolved: RoomAndService = {
                service: isBlank(service) ? res.service : service,
                room: isBlank(currentRoom) ? findValidRoom(res.room) : findValidRoom(currentRoom),
              };
              resolve(resolved);
            })
            .catch(reject);
        } else {
          resolve({ room: findValidRoom(currentRoom), service });
        }
      } else {
        const defaults = checkDefaults();
        resolve({ room: findValidRoom(defaults.room), service: defaults.service });
      }
    });
  }
}

function findValidRoom(room: string | undefined): string | undefined {
  if (!room) {
    return room;
  }
  if (!validRooms || validRooms.length === 0) {
    return room;
  }
  return _.find(validRooms, (vr) => vr.toLowerCase() === room.toLowerCase());
}

function isBlank(value: string | undefined | null): value is undefined | null | '' {
  return value === undefined || value === null || value === '';
}

export default RoomServiceHelper;
