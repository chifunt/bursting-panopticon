import { Resources } from './resources.js';
import { Reputations } from './reputations.js';
import { TimeManager } from './timeManager.js';
import { Utils } from './utils.js';
import { Markers } from './markers.js';
import { Events } from './events.js';
import { Flags } from './flags.js';

export const Game = (() => {
  const debugMode = true;
  Utils.setDebugMode(debugMode);

  // The event whose marker is currently waiting on the map
  let pendingEvent = null;
  const decisionHint = document.getElementById('decision-hint');

  // Initialize game state
  const init = async () => {
    Utils.log('Game initialized.');

    // Initialize Resources and Reputations in the DOM
    Resources.init();
    Reputations.init();

    Flags.init();

    // Initialize Markers
    Markers.init();

    // Initialize Events (wait for the day data so no early event is skipped)
    await Events.init();

    // Start the game time
    TimeManager.startTime();
  };

  // Callback for when the next day begins
  const onNextDay = (day) => {
    Utils.log(`Day ${day} has begun.`);
    // Additional logic for a new day can be added here
  };

  // Handle specific time events
  const handleTimeEvent = (day, time) => {
    // Check if there's an event at the current day and time
    const event = Events.getEventByTime(day, time);
    if (event) {
      pendingEvent = event;
      Markers.showMarker(event.markerId);
      decisionHint.innerText = `${event.location} awaits you. Select the pin on the map.`;
      Utils.log(`Marker "${event.markerId}" displayed at ${time} on Day ${day}.`);

      // STOP the time here so the player can't ignore the marker
      TimeManager.stopTime();
    }
  };

  // Handle marker click events to show associated events
  const handleMarkerClick = (markerId) => {
    // Only the marker of the scheduled event opens it
    if (!pendingEvent || pendingEvent.markerId !== markerId) return;
    const event = pendingEvent;
    pendingEvent = null;
    decisionHint.innerText = '';
    Markers.hideMarker(markerId);
    Events.showEvent(event);
  };

  // Expose methods
  return {
    init,
    onNextDay,
    handleTimeEvent,
    Resources,
    Reputations,
    TimeManager,
    Markers,
    Events,
    handleMarkerClick
  };
})();
