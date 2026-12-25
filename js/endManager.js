import { Utils } from './utils.js';
import { Resources } from './resources.js';
import { Reputations } from './reputations.js';

export const EndManager = (() => {
  // Select the end screen elements
  const endScreen = document.getElementById('end-screen');
  const endImage = endScreen.querySelector('img');
  const finishButton = endScreen.querySelector('button');
  const endResources = document.getElementById('end-resources');
  const endReputations = document.getElementById('end-reputations');

  /**
   * Fills a summary list with the final values and their icons.
   */
  const fillSummary = (list, values, iconFor, labelFor) => {
    list.innerHTML = '';
    Object.entries(values).forEach(([name, value]) => {
      const item = document.createElement('li');
      const icon = document.createElement('img');
      icon.src = iconFor(name);
      icon.alt = '';
      icon.draggable = false;
      const amount = document.createElement('strong');
      amount.innerText = value;
      const label = document.createElement('span');
      label.innerText = labelFor(name.charAt(0).toUpperCase() + name.slice(1));
      item.append(icon, amount, label);
      list.appendChild(item);
    });
  };

  /**
   * Displays the end screen with the appropriate image based on the ending type.
   * @param {string} endingType - The type of ending to display.
   */
  const showEndScreen = (endingType) => {
    // Determine the image based on the ending type
    switch (endingType) {
      case 'max_day':
        endImage.src = 'assets/images/main-menu.jpg';
        break;
      // Future cases for different endings can be added here
      default:
        endImage.src = 'assets/images/main-menu.jpg';
    }

    // Summarize the state the player leaves Bullospolis in
    fillSummary(endResources, Resources.resources, name => `assets/images/${name}.png`, name => name);
    fillSummary(endReputations, Reputations.reputations, name => `assets/images/bubble_${name}.png`, name => `${name} Bubbles`);

    // Display the end screen
    endScreen.style.display = 'flex';
    Utils.log('End screen displayed.');

    // Add event listener to the finish button
    finishButton.addEventListener(
      'click',
      () => {
        finishGame();
      },
      { once: true } // Ensures the listener is only called once
    );
  };

  /**
   * Handles the game finish action.
   */
  const finishGame = () => {
    Utils.log('Game finished.');
    // Redirect to the main menu or reload the game
    window.location.reload();
  };

  return {
    showEndScreen,
  };
})();
