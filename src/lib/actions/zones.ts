import type { SonosApiLike, SonosPlayer, SonosZone } from '../../types/index.js';

function simplifyPlayer(player: SonosPlayer) {
  return {
    uuid: player.uuid,
    state: player.state,
    playMode: player.currentPlayMode,
    roomName: player.roomName,
    coordinator: player.coordinator.uuid,
    groupState: player.groupState,
  };
}

function simplifyZones(zonesList: SonosZone[]) {
  return zonesList.map((zone) => ({
    uuid: zone.uuid,
    coordinator: simplifyPlayer(zone.coordinator),
    members: zone.members.map(simplifyPlayer),
  }));
}

function zones(player: SonosPlayer): Promise<ReturnType<typeof simplifyZones>> {
  return Promise.resolve(simplifyZones(player.system.zones));
}

/** Registers the `zones` Sonos action to return the current Sonos zone topology. */
export default function register(api: SonosApiLike): void {
  api.registerAction('zones', zones);
}
