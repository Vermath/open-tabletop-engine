# Carry a torch through the dark

Put two sentries around a corner. Give a player a bullseye lantern, ask which way they point it, then let them sweep the beam from one sentry to the other.

## Hand someone the light

1. In scene settings choose **Player visibility → Dynamic lighting**. Give the player control of a token, enable its vision and set a useful range. With **Authored fog**, lights add color while fog and token vision govern sight.
2. Right-click the token or focus it and press **Shift+F10**. Choose **Carried light**. You can also open the token inspector and select **Attach light**.
3. Choose **Torch**, **Lantern**, **Bullseye** or **Wisp**. The preview shows the shape and direction. The map adds shadows from walls and doors.
4. Leave **Allow owners to switch and aim this light** checked to let players operate it. Choose **Attach light**. Uncheck the option to reserve control for editors.
5. Open the player preview to check what that player sees. Another character can use the light if they can see the carrier and the illuminated ground.

| Preset | Bright | Total reach | Beam | Glow |
| --- | ---: | ---: | --- | --- |
| Torch | 20 ft | 40 ft | All directions | Flicker |
| Lantern | 30 ft | 60 ft | All directions | Steady |
| Bullseye | 60 ft | 120 ft | 45° | Steady |
| Wisp | 10 ft | 20 ft | All directions | Pulse |

**Total** includes the bright radius. Set **Bright** to zero for dim light throughout. Distances use five feet per grid unit. On a gridless map the fields use pixels. Adjust the reach to the scale of the artwork.

## Play at the table

- Choose **Turn light off** or **Turn light on** in the token menu for a quick switch. A locked piece keeps its current setting until an editor changes it.
- For a beam, choose **Carried light**, drag the compass and select **Apply light**. Arrow keys turn the compass by 15°. Hold Shift to aim by 1°. The miniature keeps its facing.
- A GM can use **Remove light** to take the lamp away. Travel through [stairs and portals](scene-levels.md) keeps the lamp on its token. The light follows confirmed movement and undo.
- **Pause map motion for me** and reduced motion keep the glow steady. Animation only affects the light’s appearance. The lamp makes no sound.

## Check what each player can see

Open [Sight & senses](token-sight.md) to try a character’s own field of view and range against the current lamps. Turning the character’s sight leaves the beam pointed in its original direction.

The lamp provides illumination. A character still needs their own sight line and range. Walls and closed doors stop both sight and light. Hide fog, a roof that remains closed for that player or magical darkness can conceal the carrier. When the carrier is out of view, that player receives no beam or glow from the lamp. A hidden token, a token on the GM layer or a map object emits no light.

[Map memory](map-memory.md) records visible ground at the start and end of confirmed movement. [Plan move](movement-planner.md) also samples the beam along the route. A stationary sweep can reveal a guard in the moment. To remember the ground there, face the beam that way when moving. Shared discovery never grants sight of the guard to another seat.

Lamp settings travel with tokens in campaign archives. Each gridded preset converts to map pixels when attached, so check its reach on floors with different scales.
