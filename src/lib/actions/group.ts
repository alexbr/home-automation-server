import logger from '../logger.js';
import type { SonosApiLike } from '../../types/index.js';

function addToGroup(player: any, values: any[]): any {
  const joiningRoomName = decodeURIComponent(values[0]);
  const joiningPlayer = player.system.getPlayer(joiningRoomName);
  if (!joiningPlayer) {
    logger.warn(`Room ${joiningRoomName} not found - can't group with ${player.roomName}`);
    return Promise.reject(new Error(`Room ${joiningRoomName} not found - can't group with ${player.roomName}`));
  }
  return attachTo(joiningPlayer, player.coordinator);
}

function joinPlayer(player: any, values: any[]): any {
  const receivingRoomName = decodeURIComponent(values[0]);
  const receivingPlayer = player.system.getPlayer(receivingRoomName);
  if (!receivingPlayer) {
    logger.warn(`Room ${receivingRoomName} not found - can't make ${player.roomName} join it`);
    return Promise.reject(new Error(`Room ${receivingRoomName} not found - can't make ${player.roomName} join it`));
  }
  return attachTo(player, receivingPlayer.coordinator);
}

function rinconUri(player: any): string {
  return `x-rincon:${player.uuid}`;
}

function attachTo(player: any, coordinator: any): any {
  return player.setAVTransport(rinconUri(coordinator));
}

function isolate(player: any): any {
  return player.becomeCoordinatorOfStandaloneGroup();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('add', addToGroup);
  api.registerAction('isolate', isolate);
  api.registerAction('ungroup', isolate);
  api.registerAction('leave', isolate);
  api.registerAction('join', joinPlayer);
}
