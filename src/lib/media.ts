import heroStudio from '../assets/images/hero_studio_workspace_1798409573112.jpg';
import productLaunch from '../assets/images/media_card_product_launch_1798409574572.jpg';
import coffeeCreator from '../assets/images/media_card_coffee_creator_1798409575408.jpg';
import cityArchitecture from '../assets/images/media_card_city_architecture_1798409573817.jpg';
import telegramControl from '../assets/images/telegram_control_visual_1798409574822.jpg';

export const APP_IMAGES = {
  heroStudio,
  productLaunch,
  coffeeCreator,
  cityArchitecture,
  telegramControl,
};

export interface PresetMedia {
  id: string;
  label: string;
  url: string;
}

export const PRESET_MEDIA: PresetMedia[] = [
  { id: 'product', label: 'Studio Product Shot', url: productLaunch },
  { id: 'coffee', label: 'Morning Creator Desk', url: coffeeCreator },
  { id: 'architecture', label: 'Golden Hour Facade', url: cityArchitecture },
  { id: 'workspace', label: 'Command Studio', url: heroStudio },
];
