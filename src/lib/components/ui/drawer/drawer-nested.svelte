<script lang="ts">
	import { Drawer as DrawerPrimitive } from 'vaul-svelte';

	let {
		shouldScaleBackground = true,
		// The page asks Safari to shrink it to the room above the keyboard (interactive-widget in
		// app.html), which keeps a drawer on top of the keyboard. vaul's own lifting came on top of
		// that, raising the drawer off the top of an iPhone's screen with its white overscroll
		// extension showing below it.
		repositionInputs = false,
		open = $bindable(false),
		activeSnapPoint = $bindable(null),
		...restProps
	}: DrawerPrimitive.RootProps = $props();
</script>

<DrawerPrimitive.NestedRoot
	{shouldScaleBackground}
	{repositionInputs}
	bind:open
	bind:activeSnapPoint
	{...restProps}
/>
