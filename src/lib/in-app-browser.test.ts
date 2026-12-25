import { describe, expect, it } from 'vitest';
import { isInAppBrowser, runningInAppBrowser } from './in-app-browser';

const UA = {
  instagramIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 Instagram 330.0.0.20.114 (iPhone14,5; iOS 17_4; en_US; en-US; scale=3.00; 1170x2532; 568239874)',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 Instagram 331.0.0.37.88 Android (33/13; 480dpi; 1080x2340; samsung; SM-A536E; a53x; exynos1280; en_US; 580552633)',
  facebookIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0.38.108;FBBV/579645219;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.4;FBLC/en_US;FBOP/5]',
  facebookAndroid:
    'Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0.0.38.108;]',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 12; Redmi Note 10 Build/SKQ1.210908.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 13; SM-A536E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  chromeDesktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  samsungInternet:
    'Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-A536E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 13; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0',
};

describe('isInAppBrowser', () => {
  it.each([
    ['Instagram on iPhone', UA.instagramIos],
    ['Instagram on Android', UA.instagramAndroid],
    ['Facebook on iPhone', UA.facebookIos],
    ['Facebook on Android', UA.facebookAndroid],
    ['a plain Android WebView', UA.androidWebView],
  ])('spots %s', (_name, ua) => {
    expect(isInAppBrowser(ua)).toBe(true);
  });

  it.each([
    ['Chrome on Android', UA.chromeAndroid],
    ['Chrome on a computer', UA.chromeDesktop],
    ['Safari on iPhone', UA.safariIos],
    ['Samsung Internet', UA.samsungInternet],
    ['Firefox on Android', UA.firefoxAndroid],
  ])('leaves %s alone', (_name, ua) => {
    expect(isInAppBrowser(ua)).toBe(false);
  });

  it('is false for nothing at all', () => {
    expect(isInAppBrowser('')).toBe(false);
    expect(isInAppBrowser(null)).toBe(false);
    expect(isInAppBrowser(undefined)).toBe(false);
  });

  it('reads the running browser without throwing', () => {
    expect(typeof runningInAppBrowser()).toBe('boolean');
  });
});
