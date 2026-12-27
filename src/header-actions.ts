/** Keep the same controls in visual and keyboard order as the header changes size. */
export function createHeaderActions(documentRef: Document, narrowScreen: MediaQueryList) {
	const header = documentRef.querySelector('header')!;
	const identity = header.querySelector('.header-identity')!;
	const actions = header.querySelector<HTMLElement>('.personal-toolbar')!;
	const navigation = header.querySelector('.tab-navigation')!;
	actions.replaceChildren();
	actions.removeAttribute('aria-hidden');
	const placeActions = () => {
		const focused = documentRef.activeElement;
		const restoreFocus = focused instanceof HTMLElement && actions.contains(focused);
		if (narrowScreen.matches) {
			identity.append(actions);
		} else {
			navigation.insertBefore(actions, navigation.querySelector('.game-link'));
		}
		if (restoreFocus) {
			focused.focus({ preventScroll: true });
		}
	};
	narrowScreen.addEventListener('change', placeActions);
	placeActions();
	return actions;
}
