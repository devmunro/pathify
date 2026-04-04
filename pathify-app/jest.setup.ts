const mockAsyncStorageState = new Map<string, string>();
const mockSecureStoreState = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async (key: string) => mockAsyncStorageState.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockAsyncStorageState.set(key, value);
  }),
  removeItem: jest.fn(async (key: string) => {
    mockAsyncStorageState.delete(key);
  }),
  multiRemove: jest.fn(async (keys: string[]) => {
    keys.forEach((key) => mockAsyncStorageState.delete(key));
  }),
  getAllKeys: jest.fn(async () => Array.from(mockAsyncStorageState.keys())),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStoreState.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStoreState.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStoreState.delete(key);
  }),
}));

jest.mock("expo-router", () => ({
  useRouter: jest.fn(() => ({ replace: jest.fn(), push: jest.fn(), dismissAll: jest.fn() })),
  useFocusEffect: jest.fn((callback: () => void) => callback()),
}));

beforeEach(() => {
  mockAsyncStorageState.clear();
  mockSecureStoreState.clear();
  jest.clearAllMocks();
  jest.useRealTimers();
});
