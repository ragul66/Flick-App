// The contact's profile: tapping their photo opens it full screen (zoomable), and closing it comes
// back to the profile. Without a photo, or when it can't load, their initials are shown instead.
import React from 'react';
import { Image } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

let mockFeed = null;
jest.mock('../../../services/api', () => ({
  getStatusFeedApi: jest.fn(async () => mockFeed),
  BASE_URL: 'https://api.test',
}));

const ContactProfileSheet = require('../ContactProfileSheet').default;
const { PreferencesProvider } = require('../../../theme/ThemeProvider');

let tree;
const onClose = jest.fn();
async function render(chat) {
  jest.spyOn(Image, 'getSize').mockImplementation((uri, ok) => ok(800, 800));
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <PreferencesProvider>
          <ContactProfileSheet visible chat={{ id: '+919800000002', ...chat }} name="Priya" avatarColor="#10B981" messages={[]} onClose={onClose} />
        </PreferencesProvider>
      </SafeAreaProvider>
    );
  });
}
const press = (label) =>
  act(async () => tree.root.findAll((n) => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress());
const viewer = () => tree.root.findAll((n) => n.props?.testID === 'profile-photo')[0];
const sources = () => viewer().findAll((n) => n.props?.source?.uri).map((n) => n.props.source.uri);
const texts = (node) => node.findAll((n) => n.type === 'Text').map((n) => n.props.children);

afterEach(() => act(async () => tree.unmount()));

it('opens the photo full screen, and closing it returns to the profile', async () => {
  await render({ avatar_url: '/uploads/images/priya.jpg' });
  expect(viewer()).toBeUndefined();
  await press('View Priya’s photo');
  expect(new Set(sources())).toEqual(new Set(['https://api.test/uploads/images/priya.jpg']));
  await press('Close photo');
  expect(viewer()).toBeUndefined();
  expect(onClose).not.toHaveBeenCalled(); // the profile is still open
});

it('shows their initials when they have no photo', async () => {
  await render({ avatar: 'PR' });
  await press('View Priya’s photo');
  expect(sources()).toEqual([]);
  expect(texts(viewer())).toContain('PR');
});

it('shows their initials when the photo can’t be loaded', async () => {
  await render({ avatar: 'PR', avatar_url: 'https://x/gone.jpg' });
  await press('View Priya’s photo');
  await act(async () => viewer().findAll((n) => typeof n.props?.onError === 'function' && n.props.source)[0].props.onError());
  expect(sources()).toEqual([]);
  expect(texts(viewer())).toContain('PR');
});

it('their stories show the photo, or the text on its own colour', async () => {
  // The fields as the server sends them (backend models.py Status.to_dict)
  mockFeed = {
    contact_statuses: [
      {
        contactId: '+919800000002',
        stories: [
          { id: 's1', type: 'text', caption: 'Coffee and books', bgGradient: '#9D174D', uri: null },
          { id: 's2', type: 'image', caption: 'Beach', uri: '/uploads/images/beach.jpg' },
        ],
      },
    ],
  };
  await render({});
  const card = (label) => tree.root.findAll((n) => n.props?.accessibilityLabel === label && n.props.onPress)[0];
  expect(JSON.stringify(card('Story: Coffee and books').props.style)).toContain('#9D174D');
  expect(card('Story: Beach').findAllByType(Image)[0].props.source.uri).toBe('https://api.test/uploads/images/beach.jpg');
  mockFeed = null;
});
