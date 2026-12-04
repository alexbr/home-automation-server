import { inspect } from 'util';
import moment from 'moment';
import Ask from 'ask-sdk-core';
import type {
  ErrorHandler,
  HandlerInput,
  RequestHandler,
  RequestInterceptor,
  ResponseBuilder,
  ResponseInterceptor,
} from 'ask-sdk-core';
import type {
  Intent,
  IntentRequest,
  Response as AlexaResponse,
  SessionEndedRequest,
  Slot,
} from 'ask-sdk-model';
import settings from '../settings.js';
import logger from './logger.js';
import SonosAPI from './sonos-api.js';
import { sendCmd } from './amp-control.js';
import type { AmpCommandOptions } from './amp-control.js';
import RoomServiceHelper from './room-service-helper.js';
import type { RoomAndService } from './room-service-helper.js';
import type {
  MusicTrack,
  SonosApiLike,
  SonosDiscovery,
  SonosPlayer,
  SonosPlayerState,
  SonosZone,
} from '../types/index.js';

const { getRequestType, getIntentName } = Ask;

const shortResponse = false;
const funnyResponse = false;
const maxSearchTracks = 5;

interface AlexaRequestContext {
  intent: Intent | undefined;
  deviceId: string | undefined;
  isDisplay: unknown;
}

interface DebugInfo {
  name: string;
  slots: Record<string, Slot> | undefined;
}

/** Injectable dependencies for {@link AlexaHandler}, primarily used for sharing services or unit testing. */
export interface AlexaHandlerDeps {
  /** Sonos action dispatcher; defaults to a new {@link SonosAPI} instance. */
  sonosApi?: Pick<SonosApiLike, 'handleAction'>;
  /** Helper for resolving and persisting per-Echo room and music service defaults. */
  roomServiceHelper?: Pick<RoomServiceHelper, 'loadRoomAndService' | 'changeCurrent'>;
  /** Function for sending commands to an external amplifier controller. */
  ampSendCmd?: (ampHost: string, cmd: string, options?: AmpCommandOptions) => Promise<string>;
}

interface SonosActionResult<T = unknown> {
  code: number;
  status: string | undefined;
  response: T;
}

/**
 * Implements Alexa Smart Skill request handlers, interceptors, and error handling
 * for controlling Sonos playback, music search, playlists/favorites, and amplifier commands.
 */
class AlexaHandler {
  discovery: SonosDiscovery;
  api: Pick<SonosApiLike, 'handleAction'>;
  roomService: Pick<RoomServiceHelper, 'loadRoomAndService' | 'changeCurrent'>;
  ampSendCmd: (ampHost: string, cmd: string, options?: AmpCommandOptions) => Promise<string>;
  debugInfo: DebugInfo | undefined = undefined;

  /**
   * Creates an Alexa handler controller bound to a Sonos discovery instance.
   *
   * @param discovery - Active Sonos discovery service used to locate players and zones.
   * @param deps - Optional dependency overrides for the Sonos API, room service, and amp control.
   */
  constructor(discovery: SonosDiscovery, deps: AlexaHandlerDeps = {}) {
    this.discovery = discovery;
    this.api = deps.sonosApi ?? new SonosAPI(settings);
    this.roomService = deps.roomServiceHelper ?? new RoomServiceHelper();
    this.ampSendCmd = deps.ampSendCmd ?? sendCmd;
  }

  /**
   * Returns ASK SDK request interceptors that log incoming envelopes and record
   * the most recent intent name and slots for `DebugIntent`.
   */
  getRequestInterceptors(): RequestInterceptor[] {
    return [
      {
        process: (handlerInput) => {
          const requestEnvelope = handlerInput.requestEnvelope;
          const requestType = getRequestType(requestEnvelope);
          const name = requestType === 'IntentRequest'
            ? getIntentName(requestEnvelope)
            : requestType;

          logger.info(requestEnvelope);

          if (name !== 'DebugIntent') {
            const intent = getIntent(handlerInput);
            this.debugInfo = {
              name,
              slots: intent?.slots,
            };
          }

          logger.info(`${name} received`);
          logger.info(this.debugInfo);
        },
      },
    ];
  }

  /** Returns ASK SDK response interceptors that log outgoing skill responses. */
  getResponseInterceptors(): ResponseInterceptor[] {
    return [
      {
        process: (_handlerInput, response) => {
          logger.info(response);
        },
      },
    ];
  }

  /** Returns the catch-all ASK SDK error handler delegating to {@link error}. */
  getErrorHandler(): ErrorHandler {
    return {
      canHandle: () => true,
      handle: (handlerInput, error) => {
        return this.error(handlerInput, error);
      },
    };
  }

  /**
   * Builds and returns all ASK SDK request handlers in priority order:
   * `CanFulfillIntentRequest`, `LaunchRequest`, intent handlers, `SessionEndedRequest`, and fallback.
   */
  getRequestHandlers(): RequestHandler[] {
    const intentMap: Record<string, (handlerInput: HandlerInput) => Promise<AlexaResponse> | AlexaResponse> = {
      FallbackIntent: async (handlerInput) => {
        const message = 'Sorry I didn\'t get that, give me some sonos commands.';
        return this.speakAndFinish(handlerInput.responseBuilder, message);
      },

      'AMAZON.FallbackIntent': async (handlerInput) => {
        const message = 'Sorry I didn\'t get that, give me some sonos commands.';
        return this.speakAndFinish(handlerInput.responseBuilder, message);
      },

      DebugIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        if (!this.debugInfo) {
          return this.speakAndFinish(responseBuilder, 'No previous intent has been recorded yet.');
        }

        let message = `OK, here you go. Intent was ${this.debugInfo.name}. `;

        const slotEntries = this.debugInfo.slots ? Object.entries(this.debugInfo.slots) : [];
        if (slotEntries.length === 0) {
          message += 'No slots.';
        } else {
          message += slotEntries.reduce((s, [slotName, slot]) => {
            const slotValue = slot?.value ?? 'empty';
            if (s) {
              s += ', ';
            }

            s += `Slot ${slotName} was ${slotValue}, `;

            const resolvedSlot = getResolvedSlot(slot);
            if (resolvedSlot) {
              s += `resolved value was ${resolvedSlot}, `;
            }

            return s;
          }, '');

          message += '.';
        }

        logger.info(message);

        return this.speakAndFinish(responseBuilder, message);
      },

      AlbumIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const album = intent?.slots?.Album?.value;
        if (!album) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const artist = getResolvedSlot(intent?.slots?.Artist);

        try {
          const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
          let query = album;
          if (artist) {
            query = `album:${album} artist:${artist}`;
          }

          await this.musicHandler(room || '', service || '', 'album', query);
          await this.sonosAction('play', room);
          let message = `Started album ${album}`;
          if (artist) {
            message += ` by ${artist}`;
          }

          return this.speakAndFinish(responseBuilder, message);
        } catch (error) {
          return this.error(handlerInput, error, { artist, album });
        }
      },

      ArtistIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const artist = getResolvedSlot(intent?.slots?.Artist);
        if (!artist) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        try {
          const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
          await this.musicHandler(room || '', service || '', 'song', 'artist:' + artist);
          const message = `Playing artist ${artist}`;
          return this.speakAndFinish(responseBuilder, message);
        } catch (error) {
          return this.error(handlerInput, error, { artist });
        }
      },

      TrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const track = intent?.slots?.Title?.value || intent?.slots?.SearchTitle?.value;

        if (!track) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        const artist = getResolvedSlot(intent?.slots?.Artist);

        let query = 'track:' + track;
        if (artist) {
          query += ' artist:' + artist;
        }

        await this.doSearch(room || '', service || '', 'song', query);
        let message = `Queuing song ${track}`;
        if (artist) {
          message += ` by ${artist}`;
        }
        return this.speakAndFinish(responseBuilder, message);
      },

      SearchIntent: async (handlerInput) => {
        const { responseBuilder, attributesManager } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        const sessionAttributes = attributesManager.getSessionAttributes();

        // 1-indexed track number from client
        const selectedTrack = intent?.slots?.TrackNumber?.value;

        // We're in the second step, track was selected from a list
        if (selectedTrack) {
          const tracksToSelect = sessionAttributes.tracksToSelect as MusicTrack[] | undefined;
          const trackIndex = Number(selectedTrack);

          if (
            !Array.isArray(tracksToSelect)
            || !Number.isInteger(trackIndex)
            || trackIndex < 1
            || trackIndex > tracksToSelect.length
          ) {
            return this.speakAndFinish(responseBuilder, 'Next time select a valid track number, bonehead.');
          }

          const track = tracksToSelect[trackIndex - 1];
          await this.playTrack(track, room || '');

          return this.speakAndFinish(
            responseBuilder,
            `OK. Playing ${track.trackName} by ${track.artistName}.`
          );
        }

        const song = intent?.slots?.Title?.value || intent?.slots?.SearchTitle?.value;

        if (!song) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const artist = getResolvedSlot(intent?.slots?.Artist);

        let query = `track:${song}`;
        if (artist) {
          query = `${query} artist:${artist}`;
        }

        const type = 'song';
        const values = [service, type, query];

        const actionResponse = await this.sonosAction<{ queueTracks?: MusicTrack[] }>('search', room, values);
        const tracks = actionResponse.response?.queueTracks;

        if (!tracks || tracks.length === 0) {
          return this.speakAndFinish(responseBuilder, `Sorry, no matches for ${song}.`);
        }

        const firstTrack = tracks[0];

        if (tracks.length === 1) {
          await this.playTrack(firstTrack, room || '');
          return this.speakAndFinish(
            responseBuilder,
            `OK. Playing ${firstTrack.trackName} by ${firstTrack.artistName}.`
          );
        }

        let message = '';
        let foundTrack: MusicTrack | undefined;
        const tracksToSelect: MusicTrack[] = [];

        for (let number_ = 0; number_ < tracks.length; number_++) {
          const track = tracks[number_];
          if (
            track.trackName.toLowerCase() === song.toLowerCase()
            && artist
            && track.artistName.toLowerCase() === artist.toLowerCase()
          ) {
            foundTrack = track;
            break;
          }

          tracksToSelect.push(track);

          message += `${number_ + 1}. ${track.trackName} by ${track.artistName}. `;

          if (number_ === maxSearchTracks - 1) {
            break;
          }
        }

        if (!foundTrack) {
          sessionAttributes.tracksToSelect = tracksToSelect;
          attributesManager.setSessionAttributes(sessionAttributes);
          const question = cleanSpeech(`Choose a track: ${message}`);
          return responseBuilder
            .speak(question)
            .reprompt(question)
            .addElicitSlotDirective('TrackNumber', intent)
            .getResponse();
        }

        await this.playTrack(foundTrack, room || '');
        return this.speakAndFinish(
          responseBuilder,
          `OK. Playing ${foundTrack.trackName} by ${foundTrack.artistName}.`
        );
      },

      MusicIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const name = intent?.slots?.Title?.value;
        logger.info('looking for music', name);
        if (!name) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.musicHandler(room || '', service || '', 'song', name);
        const message = `Queued song ${name}`;
        return this.speakAndFinish(responseBuilder, message);
      },

      MusicRadioIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const artist = getResolvedSlot(intent?.slots?.Artist);
        logger.info('looking for artist', artist);
        if (!artist) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.musicHandler(room || '', service || '', 'station', artist);
        const message = `Started ${artist} radio`;
        return this.speakAndFinish(responseBuilder, message);
      },

      PlayMoreByArtistIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.moreMusicHandler(room || '', service || '', 'song');
        return this.ok(responseBuilder);
      },

      PlayMoreLikeTrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room, service } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.moreMusicHandler(room || '', service || '', 'station');
        return this.ok(responseBuilder);
      },

      PlayPresetIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent } = getRequestContext(handlerInput);
        const preset = intent?.slots?.Preset?.value;
        if (!preset) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        await this.sonosAction('preset', null, [preset.toLowerCase()]);
        return this.ok(responseBuilder);
      },

      PlaylistIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const preset = intent?.slots?.Preset?.value;
        if (!preset) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        try {
          const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
          return await this.playlistHandler(handlerInput, room || '', preset, 'playlist');
        } catch (error) {
          return this.error(handlerInput, error, { preset });
        }
      },

      FavoriteIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const favorite = getResolvedSlot(intent?.slots?.Preset);
        logger.info(`found favorite ${favorite}`);
        if (!favorite) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        try {
          const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
          return await this.playlistHandler(handlerInput, room || '', favorite, 'favorite');
        } catch (error) {
          return this.error(handlerInput, error, { favorite });
        }
      },

      ChangeRoomIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const room = intent?.slots?.Room?.value;
        logger.info(`Changing ${deviceId} to ${room}`);
        if (!room) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        await this.changeCurrent(deviceId, room);
        return this.ok(responseBuilder);
      },

      ChangeServiceIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        let service = intent?.slots?.Service?.value;
        if (!service) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        service = service.toLowerCase();

        if (!settings.validServices || !settings.validServices.includes(service)) {
          const message = 'Please provide a valid service';
          return responseBuilder
            .speak(message)
            .reprompt(message)
            .addElicitSlotDirective('Service', intent)
            .getResponse();
        }

        await this.changeCurrent(deviceId, undefined, service);
        return this.ok(responseBuilder);
      },

      ChangeRoomAndServiceIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const room = intent?.slots?.Room?.value;
        if (!room) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        let service = intent?.slots?.Service?.value;
        if (!service) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        service = service.toLowerCase();

        if (!settings.validServices || !settings.validServices.includes(service)) {
          const message = 'Please provide a valid service';
          return responseBuilder
            .speak(message)
            .reprompt(message)
            .addElicitSlotDirective('Service', intent)
            .getResponse();
        }

        await this.changeCurrent(deviceId, room, service);
        return this.ok(responseBuilder);
      },

      PauseAllIntent: async (handlerInput) => {
        await this.sonosAction('pauseAll');
        return this.ok(handlerInput.responseBuilder);
      },

      PauseIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.sonosAction('pause', room);
        return this.ok(responseBuilder);
      },

      ResumeAllIntent: async (handlerInput) => {
        await this.sonosAction('resumeAll');
        return this.ok(handlerInput.responseBuilder);
      },

      ResumeIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);

        await this.sonosAction('play', room);
        return this.ok(responseBuilder);
      },

      SetSleepIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const durationIntent = intent?.slots?.Duration?.value;
        if (!durationIntent) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        logger.info('got duration', durationIntent);

        let duration = moment.duration(durationIntent);

        // Sonos sleep must be < 1 day (or even smaller?)
        // Set to 1s less than one day
        if (duration.days() >= 1) {
          duration = moment.duration('PT' + (24 * 3600 - 1) + 'S');
        }

        const durationSecs = duration.asSeconds();
        let message = '';
        let remainder = durationSecs;

        // Shouldn't hit this...
        const days = Math.floor(remainder / (24 * 3600));
        if (days) {
          message += days + (days > 1 ? ' days ' : ' day ');
          remainder %= days * 24 * 3600;
        }

        const hours = Math.floor(remainder / 3600);
        if (hours) {
          message += hours + (hours > 1 ? ' hours ' : ' hour ');
          remainder %= hours * 3600;
        }

        const minutes = Math.floor(remainder / 60);
        if (minutes) {
          message += minutes + (minutes > 1 ? ' minutes ' : ' minute ');
          remainder %= minutes * 60;
        }

        if (remainder) {
          message += remainder + (remainder > 1 ? ' seconds' : ' second');
        }

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.sonosAction('sleep', room, [durationSecs]);
        return this.speakAndFinish(responseBuilder, `Ok. Sleeping in ${message.trim()}`);
      },

      SetSleepOffIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.sonosAction('sleep', room, ['off']);
        return this.ok(responseBuilder);
      },

      SetVolumeIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const volume = intent?.slots?.Percent?.value;
        if (!volume) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        return this.volumeHandler(handlerInput, room || '', volume);
      },

      VolumeDownIntent: async (handlerInput) => {
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        const volume: string | number = intent?.slots?.Volume?.value ?? 5;

        const volDown = `-${volume}`;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'voldown', { amount: volume }).catch((err) => logger.error(err));
        return this.volumeHandler(handlerInput, room || '', volDown);
      },

      VolumeUpIntent: async (handlerInput) => {
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        const volume: string | number = intent?.slots?.Volume?.value ?? 5;

        const volUp = `+${volume}`;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'volup', { amount: volume }).catch((err) => logger.error(err));

        return this.volumeHandler(handlerInput, room || '', volUp);
      },

      NextTrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.actOnCoordinator('next', room || '');
        return this.ok(responseBuilder);
      },

      PreviousTrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.actOnCoordinator('previous', room || '');
        return this.ok(responseBuilder);
      },

      WhatsPlayingIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        const actionResponse = await this.sonosAction<SonosPlayerState>('state', room);
        const stateResponse = actionResponse.response;
        const currentTrack = stateResponse.currentTrack;
        let responseText: string;

        if (currentTrack.title.startsWith('x-sonosapi')) {
          responseText = `This is ${currentTrack.artist}.`;
        } else {
          const stateResponses = [
            `This is ${currentTrack.title} by ${currentTrack.artist}.`,
            `We're listening to ${currentTrack.title} by ${currentTrack.artist}.`,
            `${currentTrack.title} by ${currentTrack.artist}.`,
          ];

          responseText = stateResponses[Math.floor(Math.random() * stateResponses.length)];
        }

        responseBuilder.withSimpleCard('What\'s playing', responseText);

        return this.speakAndFinish(responseBuilder, responseText);
      },

      MuteIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'mute').catch((err) => logger.error(err));

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.sonosAction('mute', room);
        return this.ok(responseBuilder);
      },

      UnmuteIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'mute').catch((err) => logger.error(err));

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.sonosAction('unmute', room);
        return this.ok(responseBuilder);
      },

      ClearQueueIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.actOnCoordinator('clearqueue', room || '');
        return this.ok(responseBuilder);
      },

      RepeatIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const toggle = intent?.slots?.Toggle?.value;
        if (!toggle) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        return this.toggleHandler(responseBuilder, room || '', toggle, 'repeat');
      },

      ShuffleIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const toggle = intent?.slots?.Toggle?.value;
        if (!toggle) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        return this.toggleHandler(responseBuilder, room || '', toggle, 'shuffle');
      },

      CrossfadeIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const toggle = intent?.slots?.Toggle?.value;
        if (!toggle) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        return this.toggleHandler(responseBuilder, room || '', toggle, 'crossfade');
      },

      UngroupIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        await this.sonosAction('isolate', room);
        return this.ok(responseBuilder);
      },

      JoinGroupIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const joiningRoom = intent?.slots?.JoiningRoom?.value;
        if (!joiningRoom) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        let playingRoom = intent?.slots?.PlayingRoom?.value;

        const { room } = await this.loadRoomAndService(deviceId, playingRoom);
        if (isBlank(playingRoom)) {
          playingRoom = room;
        }

        await this.sonosAction('join', joiningRoom, [playingRoom]);
        return this.ok(responseBuilder);
      },

      // Amp handlers
      AmpOnIntent: async (handlerInput) => {
        await this.sendAmpCommand(getRequestContext(handlerInput), 'pwron');
        return this.ok(handlerInput.responseBuilder);
      },

      AmpOffIntent: async (handlerInput) => {
        await this.sendAmpCommand(getRequestContext(handlerInput), 'pwroff');
        return this.ok(handlerInput.responseBuilder);
      },

      AmpVolumeUpIntent: async (handlerInput) => {
        await this.sendAmpCommand(getRequestContext(handlerInput), 'volup', { amount: 5 });
        return this.ok(handlerInput.responseBuilder);
      },

      AmpVolumeDownIntent: async (handlerInput) => {
        await this.sendAmpCommand(getRequestContext(handlerInput), 'voldown', { amount: 5 });
        return this.ok(handlerInput.responseBuilder);
      },

      AmpMuteIntent: async (handlerInput) => {
        await this.sendAmpCommand(getRequestContext(handlerInput), 'mute');
        return this.ok(handlerInput.responseBuilder);
      },

      AmpTunerIntent: async (handlerInput) => {
        await this.sendAmpCommand(getRequestContext(handlerInput), 'bal');
        return this.ok(handlerInput.responseBuilder);
      },

      AmpPhonoIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;

        await this.sendAmpCommand(ctx, 'phono');
        const { room } = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
        this.sonosAction('pause', room).catch((err) => logger.error(err));
        return this.ok(responseBuilder);
      },

      'AMAZON.HelpIntent': (handlerInput) => {
        const speech = 'You can tell Sonos to play music, pause, resume, change volume, or control the amp.';
        return handlerInput.responseBuilder
          .speak(speech)
          .reprompt(speech)
          .getResponse();
      },

      'AMAZON.CancelIntent': (handlerInput) => {
        return this.speakAndFinish(handlerInput.responseBuilder, 'Cancelled.');
      },

      'AMAZON.StopIntent': (handlerInput) => {
        return this.speakAndFinish(handlerInput.responseBuilder, 'Goodbye.');
      },
    };

    const supportedIntents = new Set(Object.keys(intentMap));

    const canFulfillHandler: RequestHandler = {
      canHandle: (handlerInput) => {
        return getRequestType(handlerInput.requestEnvelope) === 'CanFulfillIntentRequest';
      },
      handle: (handlerInput) => {
        const intent = getIntent(handlerInput);
        logger.info(intent);
        const canFulfill = intent && supportedIntents.has(intent.name) ? 'YES' : 'NO';
        return handlerInput.responseBuilder
          .withCanFulfillIntent({ canFulfill })
          .getResponse();
      },
    };

    const launchRequestHandler: RequestHandler = {
      canHandle: (handlerInput) => {
        return getRequestType(handlerInput.requestEnvelope) === 'LaunchRequest';
      },
      handle: (handlerInput) => {
        const speech = 'Welcome to Sonos. Give me a command.';
        return handlerInput.responseBuilder
          .speak(speech)
          .reprompt(speech)
          .getResponse();
      },
    };

    const sessionEndedHandler: RequestHandler = {
      canHandle: (handlerInput) => {
        return getRequestType(handlerInput.requestEnvelope) === 'SessionEndedRequest';
      },
      handle: (handlerInput) => {
        const request = handlerInput.requestEnvelope.request as SessionEndedRequest;
        logger.info('session ended', request.reason);
        return handlerInput.responseBuilder.getResponse();
      },
    };

    const intentHandlers: RequestHandler[] = Object.entries(intentMap).map(([name, fn]) => {
      logger.info(`registering intent handler ${name}`);
      return {
        canHandle: (handlerInput) => {
          return getRequestType(handlerInput.requestEnvelope) === 'IntentRequest'
            && getIntentName(handlerInput.requestEnvelope) === name;
        },
        handle: (handlerInput) => fn(handlerInput),
      };
    });

    const unhandledHandler: RequestHandler = {
      canHandle: () => true,
      handle: (handlerInput) => {
        return this.speakAndFinish(handlerInput.responseBuilder, 'Sorry, I didn\'t get that.');
      },
    };

    return [
      canFulfillHandler,
      launchRequestHandler,
      ...intentHandlers,
      sessionEndedHandler,
      unhandledHandler,
    ];
  }

  /**
   * Resolves the target room from the Alexa request context and sends a command to
   * the room's configured amplifier controller, if one is mapped in `settings.ampControl`.
   *
   * @param ctx - Extracted Alexa request context containing intent slots and device ID.
   * @param cmd - Amplifier command identifier (e.g. `'pwron'`, `'volup'`, `'mute'`).
   * @param options - Optional command options such as repeat `amount`.
   * @returns The amp controller response body, or `undefined` if no amp is configured for the room.
   */
  async sendAmpCommand(ctx: AlexaRequestContext, cmd: string, options?: AmpCommandOptions): Promise<string | undefined> {
    const { intent, deviceId } = ctx;

    const response = await this.loadRoomAndService(deviceId, intent?.slots?.Room?.value);
    const { room } = response;
    const ampSettings = settings.ampControl?.find(
      (ac) => Boolean(room && room.toLowerCase() === ac.room.toLowerCase())
    );
    if (ampSettings) {
      return this.ampSendCmd(ampSettings.host, cmd, options);
    }
    return undefined;
  }

  /**
   * Plays a specific resolved music track on the given Sonos room via the `playTrack` action.
   *
   * @param track - Track descriptor with Sonos URI and DIDL-Lite metadata.
   * @param room - Target Sonos room name.
   */
  playTrack(track: MusicTrack, room: string): Promise<SonosActionResult> {
    return this.sonosAction('playTrack', room, [track]);
  }

  /**
   * Invokes a registered Sonos action against a discovered player (or any player when no room is specified).
   *
   * @typeParam T - Expected response payload type from the Sonos action.
   * @param action - Registered Sonos action name (case-insensitive).
   * @param room - Optional Sonos room name; defaults to any discovered player if omitted or not found.
   * @param values - Optional positional arguments passed to the Sonos action.
   * @returns Normalized action result with HTTP-like status code and payload.
   * @throws Structured error object with `code: 500` when no Sonos system is discovered or the action rejects.
   */
  async sonosAction<T = unknown>(action: string, room?: string | null, values?: unknown[]): Promise<SonosActionResult<T>> {
    const discovery = this.discovery;

    if (discovery.zones.length === 0) {
      const message = 'No sonos system has been discovered.';
      logger.error(message);
      throw { code: 500, status: 'error', error: message };
    }

    const actionValues = values || [];

    logger.info('sonosAction: ', action, room, actionValues);

    let player: SonosPlayer | undefined;

    if (room) {
      player = discovery.getPlayer(decodeURIComponent(room));
    }

    if (!player) {
      player = discovery.getAnyPlayer();
    }

    const opt = {
      action: (action || '').toLowerCase(),
      values: actionValues,
      player,
    };

    try {
      const response = await this.api.handleAction(opt);
      let status: string | undefined;

      if (!response || (response as object).constructor?.name === 'IncomingMessage') {
        status = 'success';
      } else if (
        Array.isArray(response)
        && response.length > 0
        && (response[0] as object | undefined)?.constructor?.name === 'IncomingMessage'
      ) {
        status = 'success';
      }

      return { code: 200, status, response: response as T };
    } catch (error: unknown) {
      logger.error(error);
      const err = error instanceof Error ? error : undefined;
      throw {
        code: 500,
        status: 'error',
        error: err ? err.message : error,
        stack: err ? err.stack : error,
      };
    }
  }

  /**
   * Executes a `musicSearch` Sonos action directly on the specified room.
   *
   * @param room - Target Sonos room name.
   * @param service - Music service identifier (e.g. `'spotify'`, `'apple'`, `'library'`).
   * @param type - Search media type (e.g. `'song'`, `'album'`, `'station'`).
   * @param query - Search query string.
   */
  doSearch(room: string, service: string, type: string, query: string): Promise<SonosActionResult> {
    const values = [service.toLowerCase(), type, query];
    return this.sonosAction('musicSearch', room, values);
  }

  /**
   * Dispatches a music playback request either as a Sonos preset or as a `musicSearch`
   * action routed to the room's zone coordinator.
   *
   * @param room - Target Sonos room name.
   * @param service - Music service identifier or `'presets'`.
   * @param cmd - Search media type (`'song'`, `'album'`, `'station'`, `'playlist'`).
   * @param name - Search query or preset name.
   */
  musicHandler(room: string, service: string, cmd: string, name: string): Promise<SonosActionResult> {
    const values: unknown[] = [];

    logger.info(`musicHandler name=${name}, cmd=${cmd}`);

    if (service === 'presets') {
      values.push(name);
      return this.sonosAction('preset', room, values);
    }

    values.push(service.toLowerCase(), cmd, name);

    return this.actOnCoordinator('musicSearch', room, values);
  }

  /**
   * Looks up the currently playing track in `room` and queues more music by the same artist
   * (or starts a related station) via {@link musicHandler}.
   *
   * @param room - Target Sonos room name.
   * @param service - Music service identifier.
   * @param cmd - Search mode (`'song'` or `'station'`).
   * @throws If the current track has no identifiable artist.
   */
  async moreMusicHandler(room: string, service: string, cmd: string): Promise<SonosActionResult> {
    const services = settings.validServices || [];

    logger.info(`moreMusicHandler cmd=${cmd}`);

    const res = await this.sonosAction<SonosPlayerState>('state', room);
    const result = res.response;
    logger.info(`Currently playing ${result}`);
    if (result.currentTrack.artist !== undefined) {
      let name = result.currentTrack.artist;

      if (cmd.startsWith('station') && services.includes(service)) {
        name += ' ' + result.currentTrack.title;
      }

      return this.musicHandler(room, service, cmd, name);
    }
    throw new Error('The current artist could not be identified.');
  }

  /**
   * Starts a Sonos playlist or favorite on the room's zone coordinator and resumes playback.
   *
   * @param handlerInput - ASK SDK handler input.
   * @param room - Target Sonos room name.
   * @param preset - Playlist or favorite name.
   * @param skillName - Sonos action name (`'playlist'` or `'favorite'`).
   */
  async playlistHandler(
    handlerInput: HandlerInput,
    room: string,
    preset: string,
    skillName: string
  ): Promise<AlexaResponse> {
    const values = [preset];

    try {
      const res = await this.actOnCoordinator<{ status?: string; error?: string }>(skillName, room, values);
      const result = res.response;

      if (result && result.status === 'error') {
        throw new Error(result.error);
      }

      await this.actOnCoordinator('play', room);
      const message = `Started ${skillName} ${preset}.`;
      return this.speakAndFinish(handlerInput.responseBuilder, message);
    } catch (error) {
      return this.error(handlerInput, error);
    }
  }

  /**
   * Toggles a boolean Sonos playback mode (`repeat`, `shuffle`, or `crossfade`) on or off.
   *
   * @param responseBuilder - ASK SDK response builder.
   * @param room - Target Sonos room name.
   * @param toggle - Requested state (`'on'` or `'off'`).
   * @param skillName - Mode/action name to invoke on Sonos.
   */
  async toggleHandler(
    responseBuilder: ResponseBuilder,
    room: string,
    toggle: string,
    skillName: string
  ): Promise<AlexaResponse> {
    if (!toggle || (toggle !== 'on' && toggle !== 'off')) {
      const message = `I need to know if I should turn ${skillName} on or off.`
        + `For example: Echo, tell Sonos to turn ${skillName} on.`;
      return this.speakAndFinish(responseBuilder, message);
    }

    await this.sonosAction(skillName, room, [toggle]);
    return this.speakAndFinish(responseBuilder, `${skillName} turned ${toggle}.`);
  }

  /**
   * Adjusts volume for a single room or for its entire group when the room name ends with `group`.
   *
   * @param handlerInput - ASK SDK handler input.
   * @param room - Target Sonos room name (optionally suffixed with `' group'`).
   * @param volume - Absolute percentage (`0`–`100`) or relative delta string (`'+5'`, `'-5'`).
   */
  async volumeHandler(
    handlerInput: HandlerInput,
    room: string,
    volume: string | number
  ): Promise<AlexaResponse> {
    const { responseBuilder } = handlerInput;
    const roomAndGroup = parseRoomAndGroup(room);

    if (!roomAndGroup.room) {
      const message = 'Please specify a room.';
      return this.speakAndFinish(responseBuilder, message);
    }

    const values = [volume];
    const action = roomAndGroup.group ? 'groupVolume' : 'volume';

    try {
      await this.sonosAction(action, roomAndGroup.room, values);
      return this.ok(responseBuilder);
    } catch (error) {
      return this.error(handlerInput, error);
    }
  }

  /**
   * Persists a new default room and/or music service for the specified Echo device.
   *
   * @param echoId - Alexa device identifier.
   * @param room - New default Sonos room name.
   * @param service - New default music service identifier.
   */
  async changeCurrent(echoId: string | undefined, room?: string, service?: string): Promise<RoomAndService> {
    return this.roomService.changeCurrent(echoId, room, service);
  }

  /**
   * Loads the effective room and music service for an Echo device, allowing an explicit
   * spoken room slot to override the persisted default.
   *
   * @param echoId - Alexa device identifier.
   * @param room - Optional room name spoken in the current intent.
   */
  async loadRoomAndService(echoId: string | undefined, room?: string): Promise<RoomAndService> {
    return this.roomService.loadRoomAndService(echoId, room);
  }

  /**
   * Resolves the zone coordinator for `room` via the `zones` action and executes `action` on it.
   *
   * @typeParam T - Expected response payload type.
   * @param action - Registered Sonos action name.
   * @param room - Member room name used to locate its zone coordinator.
   * @param values - Optional positional arguments passed to the Sonos action.
   */
  async actOnCoordinator<T = unknown>(action: string, room: string, values?: unknown[]): Promise<SonosActionResult<T>> {
    logger.info('actOnCoordinator', room, action);
    logger.info('getting zones');

    const res = await this.sonosAction<SonosZone[]>('zones');
    const coordinator = findCoordinatorForRoom(res.response, room);

    return this.sonosAction<T>(action, coordinator, values);
  }

  /**
   * Sanitizes speech output for SSML compatibility and returns an Alexa response that ends the session.
   *
   * @param responseBuilder - ASK SDK response builder.
   * @param message - Text or SSML fragment to speak.
   */
  speakAndFinish(responseBuilder: ResponseBuilder, message: string): AlexaResponse {
    return responseBuilder
      .speak(cleanSpeech(message))
      .withShouldEndSession(true)
      .getResponse();
  }

  /**
   * Builds a brief affirmative Alexa confirmation response and ends the session.
   *
   * @param responseBuilder - ASK SDK response builder.
   */
  ok(responseBuilder: ResponseBuilder): AlexaResponse {
    let message: string;
    if (shortResponse) {
      message = '<audio src=\'https://s3.amazonaws.com/ask-soundlibrary/ui/gameshow/amzn_ui_sfx_gameshow_positive_response_01.mp3\'/>';
    } else if (funnyResponse) {
      message = randomMessage(okMsgs.concat(funnyOkMsgs));
    } else {
      message = randomMessage(okMsgs);
    }

    return this.speakAndFinish(responseBuilder, message);
  }

  /**
   * Logs an error and builds a spoken Alexa error response (and optional error card) that ends the session.
   *
   * @param handlerInput - ASK SDK handler input.
   * @param error - Error value or structured failure payload to report.
   * @param data - Optional contextual key/value metadata logged or attached to error cards.
   */
  error(handlerInput: HandlerInput, error: unknown, data?: Record<string, unknown>): AlexaResponse {
    const { responseBuilder } = handlerInput;
    const errorMessage = getErrorMessage(error);
    const intent = getIntent(handlerInput);
    const room = intent?.slots?.Room?.value;
    let message = '';

    const errorData = Object.assign({}, data, { room });

    if (shortResponse) {
      let disMessage = '';

      if (errorMessage) {
        disMessage += errorMessage;
      }

      if (errorData) {
        disMessage += (disMessage ? '\n' : '') + inspect(errorData);
      }

      responseBuilder.withSimpleCard('Error', disMessage);

      message = '<audio src=\'soundbank://soundlibrary/ui/gameshow/amzn_ui_sfx_gameshow_negative_response_01\'/>';
    } else {
      if (funnyResponse) {
        const start = randomMessage(fuckMsgs);
        message = `${start}`;
      }

      if (errorMessage) {
        message = `${message} ${errorMessage}`.trim();
      }
    }

    return this.speakAndFinish(responseBuilder, message || 'Sorry, something went wrong.');
  }
}

function getIntent(handlerInput: HandlerInput): Intent | undefined {
  const request = handlerInput.requestEnvelope?.request;
  if (request && 'intent' in request) {
    return (request as IntentRequest).intent;
  }
  return undefined;
}

function getRequestContext(handlerInput: HandlerInput): AlexaRequestContext {
  const requestEnvelope = handlerInput.requestEnvelope;
  return {
    intent: getIntent(handlerInput),
    deviceId: requestEnvelope.context?.System?.device?.deviceId,
    isDisplay: requestEnvelope.context?.System?.device?.supportedInterfaces?.Display,
  };
}

function parseRoomAndGroup(roomArgument: string): { group: boolean; room: string | false } {
  const roomAndGroupParsed: { group: boolean; room: string | false } = {
    group: false,
    room: false,
  };

  if (!roomArgument) {
    return roomAndGroupParsed;
  }

  const groupIndex = roomArgument.indexOf('group');

  if (groupIndex && (groupIndex + 4 === roomArgument.length - 1) && roomArgument.length >= 7) {
    roomAndGroupParsed.group = true;
    roomAndGroupParsed.room = roomArgument.slice(0, Math.max(0, groupIndex - 1));
  } else {
    roomAndGroupParsed.room = roomArgument;
  }

  return roomAndGroupParsed;
}

function isBlank(value: unknown): value is undefined | null | '' {
  return value === undefined || value === null || value === '';
}

function randomMessage(msgs: string[]): string {
  return msgs[Math.floor(msgs.length * Math.random())];
}

function sayAs(message: string): string {
  return `<say-as interpret-as="interjection">${message}</say-as>`;
}

const okMsgs = [
  'ok',
  'got it',
  'sure',
  'done',
];

const funnyOkMsgs = [
  'Good <phoneme alphabet="ipa" ph="ˈʃɪt">sheet</phoneme>.',
  sayAs('bam'),
  sayAs('as you wish'),
  sayAs('giddy up'),
  sayAs('gotcha'),
  sayAs('okey dokey'),
  sayAs('quack'),
  sayAs('righto'),
  sayAs('roger'),
  sayAs('you bet'),
];

const fuckMsgs = [
  '<emphasis level="strong"><phoneme alphabet="ipa" ph="ˈfʌk">fork</phoneme></emphasis>',
  '<emphasis level="strong"><prosody rate="medium"><phoneme alphabet="ipa" ph="fʌgɛtʌbaʊtIt">fugetaboutit</phoneme></prosody></emphasis>',
  sayAs('argh'),
  sayAs('aw man'),
  sayAs('blast'),
  sayAs('d\'oh'),
  sayAs('great scott'),
  sayAs('oh brother'),
  sayAs('oh snap'),
];

function getErrorMessage(error: unknown): string | undefined {
  if (!error) {
    return;
  }

  logger.error(error);

  let message: string | undefined;
  if (typeof error === 'string') {
    message = error;
  } else if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === 'object' && error !== null && 'error' in error) {
    const inner = (error as { error: unknown }).error;
    message = typeof inner === 'string' ? inner : undefined;
  }

  if (!message || message.startsWith('Got status 500 when invoking')) {
    message = 'That didn\'t work. Please check the sonos device.';
  }

  return message;
}

function cleanSpeech(speech: string): string {
  return speech.replace(/&/g, 'and');
}

function getResolvedSlot(slot: Slot | undefined): string | undefined {
  if (!slot) {
    return;
  }

  const resolutions = slot.resolutions;
  if (
    resolutions
    && resolutions.resolutionsPerAuthority
    && resolutions.resolutionsPerAuthority.length > 0
    && resolutions.resolutionsPerAuthority[0].values
    && resolutions.resolutionsPerAuthority[0].values.length > 0
    && resolutions.resolutionsPerAuthority[0].values[0].value
  ) {
    return resolutions.resolutionsPerAuthority[0].values[0].value.name;
  }

  return slot.value;
}

function findCoordinatorForRoom(responseJson: SonosZone[], room: string): string | undefined {
  logger.info(`finding coordinator for room ${room}`);

  for (const zone of responseJson) {
    for (let j = 0; j < zone.members.length; j++) {
      const member = zone.members[j];

      if (member.roomName !== undefined && member.roomName.toLowerCase() === room.toLowerCase()) {
        return zone.coordinator.roomName;
      }
    }
  }
  return undefined;
}

export default AlexaHandler;
