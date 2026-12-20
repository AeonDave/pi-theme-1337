/** Reversible adapter for the two Pi methods with no public hook.
 * If a later owner wraps our dispatcher, leave it in place but disconnect the
 * extension (and its session) on disable. Re-enable that same link on toggle.
 */
export function methodHook<Receiver, Args extends unknown[], Result>() {
	type Method = (this: Receiver, ...args: Args) => Result;
	let binding: ReturnType<typeof bind> | undefined;

	// Keep the dispatcher's closure separate from the caller's wrap function.
	function bind<K extends string>(target: Record<K, Method>, key: K) {
		const native = target[key];
		const own = Object.hasOwn(target, key);
		let invoke = native;
		let reached = false;
		function dispatch(this: Receiver, ...args: Args) {
			reached = true;
			return invoke.apply(this, args);
		}
		return {
			enable(probe: () => boolean, wrap: (native: Method) => Method) {
				// On re-enable, distinguish a later wrapper from a replacement
				// that bypasses this link. Never stack a new hook above either.
				reached = false;
				if (!probe()) return false;
				if (target[key] === native) {
					if (!Reflect.set(target, key, dispatch) || target[key] !== dispatch) return false;
				} else if (!reached) return false;
				invoke = wrap(native);
				return true;
			},
			disable() {
				invoke = native;
				if (target[key] === dispatch) {
					if (own) Reflect.set(target, key, native);
					else Reflect.deleteProperty(target, key);
				}
				return target[key] === native;
			},
		};
	}

	return {
		enable<K extends string>(target: Record<K, Method>, key: K, probe: () => boolean, wrap: (native: Method) => Method) {
			binding ??= bind(target, key);
			return binding.enable(probe, wrap);
		},
		disable() {
			try { if (binding?.disable()) binding = undefined; } catch { /* frozen after installation: pass through */ }
		},
	};
}
