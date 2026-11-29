import { render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AppConfig } from './config';
import { ConfigProvider, useConfig } from './config-provider';

const config: AppConfig = {
  apiBase: '/api/v1',
  paymentApiUrl: 'https://payment.example.test',
  paymentPublicKey: 'pub_test_fake',
};

describe('ConfigProvider and useConfig', () => {
  it('gives descendants the config passed to the provider', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ConfigProvider config={config}>{children}</ConfigProvider>
    );

    const { result } = renderHook(() => useConfig(), { wrapper });

    expect(result.current).toEqual(config);
  });

  it('renders descendant components with the config values', () => {
    function Probe() {
      const { apiBase } = useConfig();
      return <span>{apiBase}</span>;
    }

    render(
      <ConfigProvider config={config}>
        <Probe />
      </ConfigProvider>,
    );

    expect(screen.getByText('/api/v1')).toBeInTheDocument();
  });

  it('throws a wiring error when used outside ConfigProvider', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => renderHook(() => useConfig())).toThrow(
      'useConfig must be used inside ConfigProvider',
    );

    consoleError.mockRestore();
  });
});
