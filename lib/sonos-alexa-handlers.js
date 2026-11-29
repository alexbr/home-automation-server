// @ts-check
'use strict';

import { inspect } from 'util';
import _ from 'lodash';
import moment from 'moment';
import Ask from 'ask-sdk-core';
import settings from '../settings.js';
import logger from './logger.js';
import SonosAPI from './sonos-api.js';
import { sendCmd } from './amp-control.js';
import RoomServiceHelper from './room-service-helper.js';

const { getRequestType, getIntentName } = Ask;

const defaultApi = new SonosAPI(settings);
const shortResponse = false;
const funnyResponse = false;
const maxSearchTracks = 5;
const defaultRoomService = new RoomServiceHelper();

/**
 * @typedef {import('ask-sdk-core').HandlerInput} HandlerInput
 * @typedef {import('ask-sdk-core').RequestHandler} RequestHandler
 * @typedef {import('ask-sdk-core').RequestInterceptor} RequestInterceptor
 * @typedef {import('ask-sdk-core').ResponseInterceptor} ResponseInterceptor
 * @typedef {import('ask-sdk-core').ErrorHandler} ErrorHandler
 * @typedef {import('ask-sdk-model').Response} AlexaResponse
 * @typedef {import('ask-sdk-model').Intent} AlexaIntent
 * @typedef {import('ask-sdk-model').Slot} AlexaSlot
 * @typedef {import('ask-sdk-model').IntentRequest} IntentRequest
 */

/**
 * @typedef {Object} AlexaRequestContext
 * @property {AlexaIntent | undefined} intent
 * @property {string | undefined} deviceId
 * @property {unknown} isDisplay
 */

class AlexaHandler {
  /**
   * @param {any} discovery
   * @param {{ sonosApi?: any, roomServiceHelper?: any, ampSendCmd?: typeof sendCmd }} [deps]
   */
  constructor(discovery, deps = {}) {
    this.discovery = discovery;
    this.api = deps.sonosApi || defaultApi;
    this.roomService = deps.roomServiceHelper || defaultRoomService;
    this.ampSendCmd = deps.ampSendCmd || sendCmd;
    /** @type {{ name: string, slots: Record<string, AlexaSlot> | undefined } | undefined} */
    this.debugInfo = undefined;
  }

  /**
   * Request interceptors for logging and recording last intent for DebugIntent.
   * @returns {RequestInterceptor[]}
   */
  getRequestInterceptors() {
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
              slots: intent ? intent.slots : undefined,
            };
          }

          logger.info(`${name} received`);
          logger.info(this.debugInfo);
        },
      },
    ];
  }

  /**
   * Response interceptors for logging outgoing Alexa responses.
   * @returns {ResponseInterceptor[]}
   */
  getResponseInterceptors() {
    return [
      {
        process: (_handlerInput, response) => {
          logger.info(response);
        },
      },
    ];
  }

  /**
   * Global ASK SDK v2 error handler for unexpected/uncaught errors.
   * @returns {ErrorHandler}
   */
  getErrorHandler() {
    return {
      canHandle: () => true,
      handle: (handlerInput, error) => {
        return this.error(handlerInput, error);
      },
    };
  }

  /**
   * Returns all ASK SDK v2 request handlers in dispatch order.
   * @returns {RequestHandler[]}
   */
  getRequestHandlers() {
    /** @type {Record<string, (handlerInput: HandlerInput) => Promise<AlexaResponse> | AlexaResponse>} */
    const intentMap = {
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

        if (_.isEmpty(this.debugInfo.slots)) {
          message += 'No slots.';
        } else {
          message += _.reduce(this.debugInfo.slots, (s, slot, slotName) => {
            const slotValue = _.get(slot, 'value', 'empty');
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
        const album = _.get(intent, 'slots.Album.value');
        if (!album) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const artist = getResolvedSlot(_.get(intent, 'slots.Artist'));

        try {
          const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
          let query = album;
          if (artist) {
            query = `album:${album} artist:${artist}`;
          }

          await this.musicHandler(room, service, 'album', query);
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
        const artist = getResolvedSlot(_.get(intent, 'slots.Artist'));
        if (!artist) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        try {
          const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
          await this.musicHandler(room, service, 'song', 'artist:' + artist);
          const message = `Playing artist ${artist}`;
          return this.speakAndFinish(responseBuilder, message);
        } catch (error) {
          return this.error(handlerInput, error, { artist });
        }
      },

      TrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        let track = _.get(intent, 'slots.Title.value');
        if (!track) {
          track = _.get(intent, 'slots.SearchTitle.value');
        }

        if (!track) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        const artist = getResolvedSlot(_.get(intent, 'slots.Artist'));

        let query = 'track:' + track;
        if (artist) {
          query += ' artist:' + artist;
        }

        await this.doSearch(room, service, 'song', query);
        let message = `Queuing song ${track}`;
        if (artist) {
          message += ` by ${artist}`;
        }
        return this.speakAndFinish(responseBuilder, message);
      },

      SearchIntent: async (handlerInput) => {
        const { responseBuilder, attributesManager } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        const sessionAttributes = attributesManager.getSessionAttributes();

        // 1-indexed track number from client
        const selectedTrack = _.get(intent, 'slots.TrackNumber.value');

        // We're in the second step, track was selected from a list
        if (selectedTrack) {
          const tracksToSelect = sessionAttributes.tracksToSelect;
          const trackIndex = Number(selectedTrack);

          if (!Array.isArray(tracksToSelect)
            || !Number.isInteger(trackIndex)
            || trackIndex < 1
            || trackIndex > tracksToSelect.length) {
            return this.speakAndFinish(responseBuilder, 'Next time select a valid track number, bonehead.');
          }

          const track = tracksToSelect[trackIndex - 1];
          await this.playTrack(track, room);

          return this.speakAndFinish(
            responseBuilder,
            `OK. Playing ${track.trackName} by ${track.artistName}.`
          );
        }

        let song = _.get(intent, 'slots.Title.value');
        if (!song) {
          song = _.get(intent, 'slots.SearchTitle.value');
        }

        if (!song) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const artist = getResolvedSlot(_.get(intent, 'slots.Artist'));

        let query = `track:${song}`;
        if (artist) {
          query = `${query} artist:${artist}`;
        }

        const type = 'song';
        const values = [service, type, query];

        const actionResponse = await this.sonosAction('search', room, values);
        const tracks = _.get(actionResponse, 'response.queueTracks');

        if (!tracks || tracks.length === 0) {
          return this.speakAndFinish(responseBuilder, `Sorry, no matches for ${song}.`);
        }

        const firstTrack = tracks[0];

        if (tracks.length === 1) {
          await this.playTrack(firstTrack, room);
          return this.speakAndFinish(
            responseBuilder,
            `OK. Playing ${firstTrack.trackName} by ${firstTrack.artistName}.`
          );
        }

        let message = '';
        /** @type {any} */
        let foundTrack;
        const tracksToSelect = [];

        _.each(tracks, (track, number_) => {
          if (track.trackName.toLowerCase() === song.toLowerCase()
            && artist
            && track.artistName.toLowerCase() === artist.toLowerCase()) {
            foundTrack = track;

            return false; // Aka break
          }

          tracksToSelect.push(track);

          message += `${number_ + 1}. ${track.trackName} by ${track.artistName}. `;

          if (number_ === maxSearchTracks - 1) {
            return false; // Aka break;
          }
        });

        if (!foundTrack) {
          sessionAttributes.tracksToSelect = tracksToSelect;
          attributesManager.setSessionAttributes(sessionAttributes);
          const question = cleanSpeech(`Choose a track: ${message}`);
          return responseBuilder
            .speak(question)
            .reprompt(question)
            .addElicitSlotDirective('TrackNumber')
            .getResponse();
        }

        await this.playTrack(foundTrack, room);
        return this.speakAndFinish(
          responseBuilder,
          `OK. Playing ${foundTrack.trackName} by ${foundTrack.artistName}.`
        );
      },

      MusicIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const name = _.get(intent, 'slots.Title.value');
        logger.info('looking for music', name);
        if (!name) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.musicHandler(room, service, 'song', name);
        const message = `Queued song ${name}`;
        return this.speakAndFinish(responseBuilder, message);
      },

      MusicRadioIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const artist = getResolvedSlot(_.get(intent, 'slots.Artist'));
        logger.info('looking for artist', artist);
        if (!artist) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.musicHandler(room, service, 'station', artist);
        const message = `Started ${artist} radio`;
        return this.speakAndFinish(responseBuilder, message);
      },

      PlayMoreByArtistIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.moreMusicHandler(room, service, 'song');
        return this.ok(responseBuilder);
      },

      PlayMoreLikeTrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room, service } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.moreMusicHandler(room, service, 'station');
        return this.ok(responseBuilder);
      },

      PlayPresetIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent } = getRequestContext(handlerInput);
        const preset = _.get(intent, 'slots.Preset.value');
        if (!preset) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        await this.sonosAction('preset', null, [preset.toLowerCase()]);
        return this.ok(responseBuilder);
      },

      PlaylistIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const preset = _.get(intent, 'slots.Preset.value');
        if (!preset) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        try {
          const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
          return await this.playlistHandler(handlerInput, room, preset, 'playlist');
        } catch (error) {
          return this.error(handlerInput, error, { preset });
        }
      },

      FavoriteIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const favorite = getResolvedSlot(_.get(intent, 'slots.Preset'));
        logger.info(`found favorite ${favorite}`);
        if (!favorite) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        try {
          const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
          return await this.playlistHandler(handlerInput, room, favorite, 'favorite');
        } catch (error) {
          return this.error(handlerInput, error, { favorite });
        }
      },

      ChangeRoomIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const room = _.get(intent, 'slots.Room.value');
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
        let service = _.get(intent, 'slots.Service.value');
        if (!service) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        service = service.toLowerCase();

        if (!settings.validServices || !settings.validServices.includes(service)) {
          const message = 'Please provide a valid service';
          return responseBuilder
            .speak(message)
            .reprompt(message)
            .addElicitSlotDirective('Service')
            .getResponse();
        }

        await this.changeCurrent(deviceId, undefined, service);
        return this.ok(responseBuilder);
      },

      ChangeRoomAndServiceIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const room = _.get(intent, 'slots.Room.value');
        if (!room) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        let service = _.get(intent, 'slots.Service.value');
        if (!service) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        service = service.toLowerCase();

        if (!settings.validServices || !settings.validServices.includes(service)) {
          const message = 'Please provide a valid service';
          return responseBuilder
            .speak(message)
            .reprompt(message)
            .addElicitSlotDirective('Service')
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

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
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

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));

        await this.sonosAction('play', room);
        return this.ok(responseBuilder);
      },

      SetSleepIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const durationIntent = _.get(intent, 'slots.Duration.value');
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
          remainder %= (days * 24 * 3600);
        }

        const hours = Math.floor(remainder / 3600);
        if (hours) {
          message += hours + (hours > 1 ? ' hours ' : ' hour ');
          remainder %= (hours * 3600);
        }

        const minutes = Math.floor(remainder / 60);
        if (minutes) {
          message += minutes + (minutes > 1 ? ' minutes ' : ' minute ');
          remainder %= (minutes * 60);
        }

        if (remainder) {
          message += remainder + (remainder > 1 ? ' seconds' : ' second');
        }

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.sonosAction('sleep', room, [durationSecs]);
        return this.speakAndFinish(responseBuilder, `Ok. Sleeping in ${message.trim()}`);
      },

      SetSleepOffIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.sonosAction('sleep', room, ['off']);
        return this.ok(responseBuilder);
      },

      SetVolumeIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const volume = _.get(intent, 'slots.Percent.value');
        if (!volume) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        return this.volumeHandler(handlerInput, room, volume);
      },

      VolumeDownIntent: async (handlerInput) => {
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        let volume = _.get(intent, 'slots.Volume.value');
        if (volume === undefined) {
          volume = 5;
        }

        const volDown = `-${volume}`;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'voldown', { amount: volume }).catch(err => logger.error(err));
        return this.volumeHandler(handlerInput, room, volDown);
      },

      VolumeUpIntent: async (handlerInput) => {
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        let volume = _.get(intent, 'slots.Volume.value');
        if (volume === undefined) {
          volume = 5;
        }

        const volUp = `+${volume}`;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'volup', { amount: volume }).catch(err => logger.error(err));

        return this.volumeHandler(handlerInput, room, volUp);
      },

      NextTrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.actOnCoordinator('next', room);
        return this.ok(responseBuilder);
      },

      PreviousTrackIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.actOnCoordinator('previous', room);
        return this.ok(responseBuilder);
      },

      WhatsPlayingIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        const actionResponse = await this.sonosAction('state', room);
        const stateResponse = actionResponse.response;
        const currentTrack = stateResponse.currentTrack;
        let responseText;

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
        this.sendAmpCommand(ctx, 'mute').catch(err => logger.error(err));

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.sonosAction('mute', room);
        return this.ok(responseBuilder);
      },

      UnmuteIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const ctx = getRequestContext(handlerInput);
        const { intent, deviceId } = ctx;

        // Don't worry about result
        this.sendAmpCommand(ctx, 'mute').catch(err => logger.error(err));

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.sonosAction('unmute', room);
        return this.ok(responseBuilder);
      },

      ClearQueueIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.actOnCoordinator('clearqueue', room);
        return this.ok(responseBuilder);
      },

      RepeatIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const toggle = _.get(intent, 'slots.Toggle.value');
        if (!toggle) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        return this.toggleHandler(responseBuilder, room, toggle, 'repeat');
      },

      ShuffleIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const toggle = _.get(intent, 'slots.Toggle.value');
        if (!toggle) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        return this.toggleHandler(responseBuilder, room, toggle, 'shuffle');
      },

      CrossfadeIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const toggle = _.get(intent, 'slots.Toggle.value');
        if (!toggle) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        return this.toggleHandler(responseBuilder, room, toggle, 'crossfade');
      },

      UngroupIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        await this.sonosAction('isolate', room);
        return this.ok(responseBuilder);
      },

      JoinGroupIntent: async (handlerInput) => {
        const { responseBuilder } = handlerInput;
        const { intent, deviceId } = getRequestContext(handlerInput);
        const joiningRoom = _.get(intent, 'slots.JoiningRoom.value');
        if (!joiningRoom) {
          return responseBuilder.addDelegateDirective().getResponse();
        }

        let playingRoom = _.get(intent, 'slots.PlayingRoom.value');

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
        const { room } = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
        this.sonosAction('pause', room).catch(err => logger.error(err));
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

    /** @type {RequestHandler} */
    const canFulfillHandler = {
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

    /** @type {RequestHandler} */
    const launchRequestHandler = {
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

    /** @type {RequestHandler} */
    const sessionEndedHandler = {
      canHandle: (handlerInput) => {
        return getRequestType(handlerInput.requestEnvelope) === 'SessionEndedRequest';
      },
      handle: (handlerInput) => {
        logger.info('session ended', _.get(handlerInput.requestEnvelope, 'request.reason'));
        return handlerInput.responseBuilder.getResponse();
      },
    };

    /** @type {RequestHandler[]} */
    const intentHandlers = Object.entries(intentMap).map(([name, fn]) => {
      logger.info(`registering intent handler ${name}`);
      return {
        canHandle: (handlerInput) => {
          return getRequestType(handlerInput.requestEnvelope) === 'IntentRequest'
            && getIntentName(handlerInput.requestEnvelope) === name;
        },
        handle: (handlerInput) => fn(handlerInput),
      };
    });

    /** @type {RequestHandler} */
    const unhandledHandler = {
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
   * @param {AlexaRequestContext} ctx
   * @param {string} cmd
   * @param {Record<string, unknown>} [options]
   */
  async sendAmpCommand(ctx, cmd, options) {
    const { intent, deviceId } = ctx;

    const response = await this.loadRoomAndService(deviceId, _.get(intent, 'slots.Room.value'));
    const { room } = response;
    const ampSettings = _.find(settings.ampControl, ac => room && room.toLowerCase() === ac.room.toLowerCase());
    if (ampSettings) {
      return this.ampSendCmd(ampSettings.host, cmd, options);
    }
  }

  /**
   * Plays a single track in the given room.
   * @param {any} track
   * @param {string} room
   */
  playTrack(track, room) {
    return this.sonosAction('playTrack', room, [track]);
  }

  /**
   * Interface to the sonos API.
   * @param {string} action
   * @param {string | null} [room]
   * @param {any[]} [values]
   */
  async sonosAction(action, room, values) {
    // TODO: save room
    const discovery = this.discovery;

    if (discovery.zones.length === 0) {
      const message = 'No sonos system has been discovered.';
      logger.error(message);
      throw { code: 500, status: 'error', error: message };
    }

    values = values || [];

    logger.info('sonosAction: ', action, room, values);

    let player;

    if (room) {
      player = discovery.getPlayer(decodeURIComponent(room));
    }

    if (!player) {
      player = discovery.getAnyPlayer();
    }

    const opt = {
      action: (action || '').toLowerCase(),
      values,
      player,
    };

    try {
      const response = await this.api.handleAction(opt);
      let status;

      if (!response || response.constructor.name === 'IncomingMessage') {
        status = 'success';
      } else if (Array.isArray(response)
        && response.length > 0
        && response[0].constructor.name === 'IncomingMessage') {
        status = 'success';
      }

      return { code: 200, status, response };
    } catch (error) {
      logger.error(error);
      throw {
        code: 500,
        status: 'error',
        error: error.message ? error.message : error,
        stack: error.stack ? error.stack : error,
      };
    }
  }

  /**
   * @param {string} room
   * @param {string} service
   * @param {string} type
   * @param {string} query
   */
  doSearch(room, service, type, query) {
    const values = [];
    values.push(service.toLowerCase(), type, query);

    return this.sonosAction('musicSearch', room, values);
  }

  /**
   * Handles Apple Music, Spotify, Amazon, Deezer, library, or presets. The
   * default can be specified in settings.json or changed if advanced mode is
   * turned on.
   * @param {string} room
   * @param {string} service
   * @param {string} cmd
   * @param {string} name
   */
  musicHandler(room, service, cmd, name) {
    const values = [];

    logger.info(`musicHandler name=${name}, cmd=${cmd}`);

    if (service === 'presets') {
      values.push(name);
      return this.sonosAction('preset', room, values);
    }

    values.push(service.toLowerCase(), cmd, name);

    return this.actOnCoordinator('musicSearch', room, values);
  }

  /**
   * Plays artist tracks or plays a radio station for the current track.
   * @param {string} room
   * @param {string} service
   * @param {string} cmd
   */
  async moreMusicHandler(room, service, cmd) {
    const services = settings.validServices || [];

    logger.info(`moreMusicHandler cmd=${cmd}`);

    const res = await this.sonosAction('state', room);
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
   * Handles playlists and favorites.
   * @param {HandlerInput} handlerInput
   * @param {string} room
   * @param {string} preset
   * @param {string} skillName
   */
  async playlistHandler(handlerInput, room, preset, skillName) {
    const values = [preset];

    // This first action queues up the playlist / favorite, and it shouldn't say
    // anything unless there's an error
    try {
      const res = await this.actOnCoordinator(skillName, room, values);
      const result = res.response;

      if (result && result.status === 'error') {
        throw new Error(result.error);
      }

      // The 2nd action actually plays the playlist / favorite
      await this.actOnCoordinator('play', room);
      const message = `Started ${skillName} ${preset}.`;
      return this.speakAndFinish(handlerInput.responseBuilder, message);
    } catch (error) {
      return this.error(handlerInput, error);
    }
  }

  /**
   * Handles all skills of the form /roomname/toggle/[on,off].
   * @param {HandlerInput['responseBuilder']} responseBuilder
   * @param {string} room
   * @param {string} toggle
   * @param {string} skillName
   */
  async toggleHandler(responseBuilder, room, toggle, skillName) {
    if (!toggle || (toggle !== 'on' && toggle !== 'off')) {
      const message = `I need to know if I should turn ${skillName} on or off.`
        + `For example: Echo, tell Sonos to turn ${skillName} on.`;
      return this.speakAndFinish(responseBuilder, message);
    }

    await this.sonosAction(skillName, room, [toggle]);
    return this.speakAndFinish(responseBuilder, `${skillName} turned ${toggle}.`);
  }

  /**
   * Handles up, down, & absolute volume for either an individual room or an
   * entire group.
   * @param {HandlerInput} handlerInput
   * @param {string} room
   * @param {string | number} volume
   */
  async volumeHandler(handlerInput, room, volume) {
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
   * @param {string | undefined} echoId
   * @param {string | undefined} [room]
   * @param {string | undefined} [service]
   */
  async changeCurrent(echoId, room, service) {
    return this.roomService.changeCurrent(echoId, room, service);
  }

  /**
   * @param {string | undefined} echoId
   * @param {string | undefined} [room]
   */
  async loadRoomAndService(echoId, room) {
    return this.roomService.loadRoomAndService(echoId, room);
  }

  /**
   * 1) grab zones and find the coordinator for the room being asked for
   * 2) perform an action on that coordinator
   * @param {string} action
   * @param {string} room
   * @param {any[]} [values]
   */
  async actOnCoordinator(action, room, values) {
    logger.info('actOnCoordinator', room, action);
    logger.info('getting zones');

    const res = await this.sonosAction('zones');
    const coordinator = findCoordinatorForRoom(res.response, room);

    return this.sonosAction(action, coordinator, values);
  }

  /**
   * @param {HandlerInput['responseBuilder']} responseBuilder
   * @param {string} message
   * @returns {AlexaResponse}
   */
  speakAndFinish(responseBuilder, message) {
    return responseBuilder
      .speak(cleanSpeech(message))
      .withShouldEndSession(true)
      .getResponse();
  }

  /**
   * @param {HandlerInput['responseBuilder']} responseBuilder
   * @returns {AlexaResponse}
   */
  ok(responseBuilder) {
    let message;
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
   * @param {HandlerInput} handlerInput
   * @param {any} error
   * @param {Record<string, unknown>} [data]
   * @returns {AlexaResponse}
   */
  error(handlerInput, error, data) {
    const { responseBuilder } = handlerInput;
    const errorMessage = getErrorMessage(error);
    const intent = getIntent(handlerInput);
    const room = _.get(intent, 'slots.Room.value');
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

/**
 * Extracts the Intent object from an ASK SDK v2 HandlerInput if present.
 * @param {HandlerInput} handlerInput
 * @returns {AlexaIntent | undefined}
 */
function getIntent(handlerInput) {
  const request = _.get(handlerInput, 'requestEnvelope.request');
  if (request && 'intent' in request) {
    return /** @type {IntentRequest} */ (request).intent;
  }
  return undefined;
}

/**
 * Extracts per-request intent, deviceId, and display support from HandlerInput.
 * @param {HandlerInput} handlerInput
 * @returns {AlexaRequestContext}
 */
function getRequestContext(handlerInput) {
  const requestEnvelope = handlerInput.requestEnvelope;
  return {
    intent: getIntent(handlerInput),
    deviceId: _.get(requestEnvelope, 'context.System.device.deviceId'),
    isDisplay: _.get(requestEnvelope, 'context.System.device.supportedInterfaces.Display'),
  };
}

/**
 * Given a string roomArgument that either looks like "my room" or "my room
 * group", returns an object with two members:
 *   obj.group: true if roomArgument ends with "group", false otherwise.
 *   obj.room: if roomArgument is "my room group", returns "my room"
 * @param {string} roomArgument
 * @returns {{ group: boolean, room: string | false }}
 */
function parseRoomAndGroup(roomArgument) {
  /** @type {{ group: boolean, room: string | false }} */
  const roomAndGroupParsed = {
    group: false,
    room: false,
  };

  if (!roomArgument) {
    return roomAndGroupParsed;
  }

  const groupIndex = roomArgument.indexOf('group');

  if (groupIndex && (groupIndex + 4 === (roomArgument.length - 1))
    && roomArgument.length >= 7) {
    roomAndGroupParsed.group = true;
    roomAndGroupParsed.room = roomArgument.slice(0, Math.max(0, groupIndex - 1));
  } else {
    roomAndGroupParsed.room = roomArgument;
  }

  return roomAndGroupParsed;
}

/**
 * @param {unknown} value
 */
function isBlank(value) {
  return value === undefined || value === null || value === '';
}

/**
 * @param {string[]} msgs
 * @returns {string}
 */
function randomMessage(msgs) {
  return msgs[Math.floor(msgs.length * Math.random())];
}

/**
 * @param {string} message
 */
function sayAs(message) {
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

/**
 * @param {any} error
 * @returns {string | undefined}
 */
function getErrorMessage(error) {
  if (!error) {
    return;
  }

  logger.error(error);

  let message;
  if (typeof error === 'string') {
    message = error;
  } else if (error.message) {
    message = error.message;
  } else if (error.error) {
    message = error.error;
  }

  if (!message || message.startsWith('Got status 500 when invoking')) {
    message = 'That didn\'t work. Please check the sonos device.';
  }

  return message;
}

/**
 * @param {string} speech
 */
function cleanSpeech(speech) {
  return speech.replace(/&/g, 'and');
}

/**
 * @param {AlexaSlot | undefined} slot
 * @returns {string | undefined}
 */
function getResolvedSlot(slot) {
  if (!slot) {
    return;
  }

  const resolutions = slot.resolutions;
  if (resolutions && resolutions.resolutionsPerAuthority
    && resolutions.resolutionsPerAuthority.length > 0
    && resolutions.resolutionsPerAuthority[0].values
    && resolutions.resolutionsPerAuthority[0].values.length > 0
    && resolutions.resolutionsPerAuthority[0].values[0].value) {
    return resolutions.resolutionsPerAuthority[0].values[0].value.name;
  }

  return slot.value;
}

/**
 * Given a room name, returns the name of the coordinator for that room.
 * @param {any[]} responseJson
 * @param {string} room
 * @returns {string | undefined}
 */
function findCoordinatorForRoom(responseJson, room) {
  logger.info(`finding coordinator for room ${room}`);

  for (const zone of responseJson) {
    for (let j = 0; j < zone.members.length; j++) {
      const member = zone.members[j];

      if ((member.roomName !== undefined) && (member.roomName.toLowerCase() === room.toLowerCase())) {
        return zone.coordinator.roomName;
      }
    }
  }
}

export default AlexaHandler;
