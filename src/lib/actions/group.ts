import logger from '../logger.js';
import type { SonosApiLike, SonosCoordinator, SonosPlayer } from '../../types/index.js';

function addToGroup(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const joiningRoomName = decodeURIComponent(String(values[0]));
  const joiningPlayer = player.system.getPlayer(joiningRoomName);
  if (!joiningPlayer) {
    logger.warn(`Room ${joiningRoomName} not found - can't group with ${player.roomName}`);
    return Promise.reject(new Error(`Room ${joiningRoomName} not found - can't group with ${player.roomName}`));
  }
  return attachTo(joiningPlayer, player.coordinator);
}

function joinPlayer(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const receivingRoomName = decodeURIComponent(String(values[0]));
  const receivingPlayer = player.system.getPlayer(receivingRoomName);
  if (!receivingPlayer) {
    logger.warn(`Room ${receivingRoomName} not found - can't make ${player.roomName} join it`);
    return Promise.reject(new Error(`Room ${receivingRoomName} not found - can't make ${player.roomName} join it`));
  }
  return attachTo(player, receivingPlayer.coordinator);
}

function rinconUri(coordinator: SonosCoordinator): string {
  return `x-rincon:${coordinator.uuid}`;
}

function attachTo(player: SonosPlayer, coordinator: SonosCoordinator): Promise<unknown> {
  return player.setAVTransport(rinconUri(coordinator));
}

function isolate(player: SonosPlayer): Promise<unknown> {
  return player.becomeCoordinatorOfStandaloneGroup();
}

/** Registers the `add`, `join`, `isolate`, `ungroup`, and `leave` Sonos zone grouping actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('add', addToGroup);
  api.registerAction('isolate', isolate);
  api.registerAction('ungroup', isolate);
  api.registerAction('leave', isolate);
  api.registerAction('join', joinPlayer);
}
