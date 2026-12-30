import { Store } from './data';
import { createOnboarding } from './onboarding';
import { Phone } from './phone';
import { createTabs } from './screens';
import './bloom.css';

/**
 * Bloom (github.com/techpixel/bloom) in the browser: a port of its SwiftUI demo build, laid out in the same points on the
 * same 393 x 852 screen. Everything is sample data, kept in memory until the page is left.
 */
export function mountBloom(root: HTMLElement) {
	const phone = new Phone(root, new Store());
	const start = () => phone.show(createOnboarding(phone, () => phone.show(createTabs(phone, start))));
	start();
	return phone;
}
