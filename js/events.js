// js/events.js
import { Utils } from './utils.js';
import { TimeManager } from './timeManager.js';
import { Resources } from './resources.js';
import { Reputations } from './reputations.js';
import { Flags } from './flags.js';
import { LOCATION_MARKER_MAP } from './eventsLocationMap.js';
import { AudioManager } from './audioManager.js'; // Import AudioManager

export const Events = (() => {
  let eventList = [];
  const DEFAULT_IMAGE_SRC = 'assets/images/event-wide-sample.png';

  // DOM references
  const eventPopup = document.querySelector('.event-popup');
  const eventImage = eventPopup.querySelector('img');
  const eventTitle = eventPopup.querySelector('h2');
  const eventTextContainer = eventPopup.querySelector('.event-text-container');
  const eventButtonsContainer = eventPopup.querySelector('.event-buttons-container');

  // Initialize events by loading JSON files
  const init = async () => {
    hideEventPopup();
    const dayFiles = [
      'assets/data/day1.json',
      'assets/data/day2.json',
      'assets/data/day3.json',
      'assets/data/day4.json',
      'assets/data/day5.json'
    ];

    try {
      const days = await Promise.all(dayFiles.map(async (filePath) => {
        const response = await fetch(filePath);
        if (!response.ok) {
          throw new Error(`Failed to load ${filePath}: ${response.statusText}`);
        }
        Utils.log(`Loaded events from ${filePath}`);
        return response.json();
      }));

      // Merge each day's events into the master list (in day order)
      eventList = days.flatMap(dayData =>
        dayData.events.map((evt, index) => transformJsonEvent(evt, index, dayData.day))
      );

      Utils.log('All day JSON files loaded and transformed.');
    } catch (error) {
      Utils.log(`Error initializing events: ${error.message}`);
    }
  };

  // Transform raw JSON event to internal shape
  const transformJsonEvent = (jsonEvent, index, dayNumber) => {
    const id = `event-day${dayNumber}-${jsonEvent.time || 'XX:XX'}-${index}`;
    const markerId = LOCATION_MARKER_MAP[jsonEvent.location] || 'pin-capital';

    return {
      id,
      day: dayNumber,
      time: jsonEvent.time,
      markerId,
      location: jsonEvent.location || 'The Capital',
      title: jsonEvent.title,
      imageSrc: jsonEvent.image,
      soundSrc: jsonEvent.sound || null,
      paragraphs: jsonEvent.text,
      buttons: (jsonEvent.buttons || []).map(btn => transformJsonButton(btn)),
      dependencies: jsonEvent.dependencies || [],
      triggered: false
    };
  };

  // Transform JSON button to internal structure
  const transformJsonButton = (jsonButton) => {
    // Visible consequences: resource changes first, then reputation (costs before gains)
    const effects = [];
    const outcomes = jsonButton.outcomes || {};
    for (const kind of ['resources', 'reputation']) {
      Object.entries(outcomes[kind] || {})
        .filter(([, amount]) => amount !== 0)
        .sort(([, amountA], [, amountB]) => amountA - amountB)
        .forEach(([name, amount]) => effects.push({ kind, name, amount }));
    }

    return {
      text: jsonButton.text,
      requires: jsonButton.requires || {},
      effects,
      action: () => {
        if (jsonButton.outcomes) {
          const { resources, reputation, flags } = jsonButton.outcomes;

          // Update resources
          if (resources) {
            Object.entries(resources).forEach(([resName, amount]) => {
              Resources.changeResource(resName, amount);
            });
          }

          // Update reputation
          if (reputation) {
            Object.entries(reputation).forEach(([repName, amount]) => {
              Reputations.changeReputation(repName, amount);
            });
          }

          // Update flags
          if (flags) {
            Object.entries(flags).forEach(([flagName, flagValue]) => {
              Flags.setFlag(flagName, flagValue);
            });
          }
        }

        // Close popup and resume time
        hideEventPopup();
        TimeManager.startTime();
      }
    };
  };

  // Check dependencies (flags, resources, reputation)
  const checkDependencies = (event) => {
    if (!event.dependencies || event.dependencies.length === 0) {
      return true;
    }
    for (const dep of event.dependencies) {
      const { type, name, value } = dep;
      if (type === 'flag') {
        if (Flags.getFlag(name) !== value) {
          return false;
        }
      } else if (type === 'resource') {
        if (Resources.getResource(name) < value) {
          return false;
        }
      } else if (type === 'reputation') {
        if (Reputations.getReputation(name) < value) {
          return false;
        }
      }
    }
    return true;
  };

  // Find events for a given day & time
  const getEventByTime = (day, time) => {
    return eventList.find(
      e => e.day === day && e.time === time && !e.triggered && checkDependencies(e)
    );
  };

  // Show event popup
  const showEvent = (event) => {
    if (event.triggered) return;

    // Set fallback image if the original fails
    eventImage.onerror = function () {
      if (!this.src.endsWith(DEFAULT_IMAGE_SRC)) {
        this.src = DEFAULT_IMAGE_SRC;
      }
    };
    eventImage.src = event.imageSrc;

    eventTitle.innerText = event.title;

    // Clear and populate text container
    eventTextContainer.innerHTML = '';
    event.paragraphs.forEach(par => {
      const p = document.createElement('p');
      p.innerText = par;
      eventTextContainer.appendChild(p);
    });

    // **Force scroll to top**
    eventTextContainer.scrollTop = 0;

    // Clear and populate buttons container
    eventButtonsContainer.innerHTML = '';
    let resolved = false;
    event.buttons.forEach(btn => {
      const buttonElem = document.createElement('button');
      const label = document.createElement('span');
      label.className = 'choice-text';
      label.innerText = btn.text;
      buttonElem.appendChild(label);

      // Show the choice's consequences on the button itself (works without hover)
      if (btn.effects.length > 0) {
        buttonElem.appendChild(createEffectsElement(btn.effects));
      }

      // Check if requirements are met
      const isEnabled = checkButtonRequirements(btn.requires);
      buttonElem.disabled = !isEnabled;

      // If the button is disabled, explain why on the button
      if (!isEnabled) {
        const reason = document.createElement('span');
        reason.className = 'choice-locked';
        reason.innerText = generateRequirementsTooltip(btn.requires);
        buttonElem.appendChild(reason);
        buttonElem.classList.add('disabled-button');
      }

      // Add hover sound
      buttonElem.addEventListener('mouseenter', () => {
        AudioManager.playSound('hover');
      });

      // Add click sound
      buttonElem.addEventListener('click', () => {
        AudioManager.playSound('click');
      });

      // Add the action (a decision can only be made once)
      buttonElem.addEventListener('click', () => {
        if (resolved) return;
        resolved = true;
        eventButtonsContainer.querySelectorAll('button').forEach(b => { b.disabled = true; });
        btn.action();
      });
      eventButtonsContainer.appendChild(buttonElem);
    });

    // Play event-specific sound if provided
    if (event.soundSrc) {
      const eventSound = new Audio(event.soundSrc);
      eventSound.play().catch(error => {
        console.error(`Error playing event sound "${event.soundSrc}":`, error);
      });
    }

    eventPopup.classList.add('visible');
    Utils.log(`Event "${event.id}" displayed.`);
    event.triggered = true;
  };

  // Hide event popup
  const hideEventPopup = () => {
    if (eventPopup.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    eventPopup.classList.remove('visible');
    Utils.log('Event popup hidden.');
  };

  /**
   * Helper function to check if button requirements are met
   */
  const checkButtonRequirements = (requires) => {
    if (!requires || Object.keys(requires).length === 0) {
      return true;
    }

    // Check resource requirements
    if (requires.resources) {
      for (const [resName, amount] of Object.entries(requires.resources)) {
        if (Resources.getResource(resName) < amount) {
          return false;
        }
      }
    }

    // Check reputation requirements
    if (requires.reputation) {
      for (const [repName, amount] of Object.entries(requires.reputation)) {
        if (Reputations.getReputation(repName) < amount) {
          return false;
        }
      }
    }

    // Check flag requirements
    if (requires.flags) {
      for (const [flagName, flagValue] of Object.entries(requires.flags)) {
        if (Flags.getFlag(flagName) !== flagValue) {
          return false;
        }
      }
    }

    // All requirements met
    return true;
  };

  /**
   * Helper function to generate a tooltip text based on unmet requirements
   */
  const generateRequirementsTooltip = (requires) => {
    if (!requires || Object.keys(requires).length === 0) {
      return '';
    }

    const unmet = [];

    // Check resource requirements
    if (requires.resources) {
      for (const [resName, amount] of Object.entries(requires.resources)) {
        if (Resources.getResource(resName) < amount) {
          const resourceDisplayName = resName.charAt(0).toUpperCase() + resName.slice(1);
          unmet.push(`${amount} ${resourceDisplayName} (have ${Resources.getResource(resName)})`);
        }
      }
    }

    // Check reputation requirements
    if (requires.reputation) {
      for (const [repName, amount] of Object.entries(requires.reputation)) {
        if (Reputations.getReputation(repName) < amount) {
          const reputationDisplayName = repName.charAt(0).toUpperCase() + repName.slice(1);
          unmet.push(`${amount} ${reputationDisplayName} reputation (have ${Reputations.getReputation(repName)})`);
        }
      }
    }

    // Check flag requirements
    if (requires.flags) {
      for (const [flagName, flagValue] of Object.entries(requires.flags)) {
        if (Flags.getFlag(flagName) !== flagValue) {
          const flagDisplayName = flagName.replace(/FL_/g, '').replace(/_/g, ' ').toLowerCase();
          unmet.push(`Flag "${flagDisplayName}" must be ${flagValue}`);
        }
      }
    }

    // Combine all unmet requirements into a single string
    return `Needs ${unmet.join(', ')}`;
  };

  /**
   * Helper function to render a choice's resource/reputation changes as icons
   */
  const createEffectsElement = (effects) => {
    const container = document.createElement('span');
    container.className = 'choice-effects';
    effects.forEach(({ kind, name, amount }) => {
      const displayName = name.charAt(0).toUpperCase() + name.slice(1);
      const signed = `${amount > 0 ? '+' : '\u2212'}${Math.abs(amount)}`;
      const effect = document.createElement('span');
      effect.className = `effect ${amount > 0 ? 'gain' : 'loss'}`;
      effect.title = kind === 'resources'
        ? `${displayName} ${signed}`
        : `${displayName} Bubbles reputation ${signed}`;

      const icon = document.createElement('img');
      icon.src = kind === 'resources' ? `assets/images/${name}.png` : `assets/images/bubble_${name}.png`;
      icon.alt = kind === 'resources' ? displayName : `${displayName} reputation`;
      icon.draggable = false;
      effect.append(icon, signed);
      container.appendChild(effect);
    });
    return container;
  };

  // Expose methods
  return {
    init,
    showEvent,
    hideEventPopup,
    getEventByTime
  };
})();
