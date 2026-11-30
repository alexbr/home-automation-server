import type { SonosApiLike } from '../../types/index.js';

function simplifyPlayer(player: any) {
  return {
    uuid: player.uuid,
    state: player.state,
    playMode: player.currentPlayMode,
    roomName: player.roomName,
    coordinator: player.coordinator.uuid,
    groupState: player.groupState,
  };
}

function simplifyZones(zonesList: any[]) {
  return zonesList.map((zone) => ({
    uuid: zone.uuid,
    coordinator: simplifyPlayer(zone.coordinator),
    members: zone.members.map(simplifyPlayer),
  }));
}

function zones(player: any): Promise<any[]> {
  return Promise.resolve(simplifyZones(player.system.zones));
}

export default function register(api: SonosApiLike): void {
  api.registerAction('zones', zones);
}
