/** The scrolling part of any screen you type in. Keeps the whole box you're typing in above the keyboard. */
import { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { Keyboard, ScrollView, ScrollViewInstance, ScrollViewProps, TextInput } from 'react-native';

/** Space kept under the box, so the button below it shows too. */
const ROOM = 80;

export default function FormScroll({ ref, onScroll, onContentSizeChange, ...props }: ScrollViewProps & { ref?: React.Ref<ScrollViewInstance> }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  useImperativeHandle(ref, () => scroll.current!, []);

  // On its own, iOS only makes room for the line with the cursor, which hides most of a bigger box.
  const showWholeBox = useCallback(() => {
    const view = scroll.current?.getNativeScrollRef();
    const box = TextInput.State.currentlyFocusedInput();
    const keyboard = Keyboard.metrics();
    if (!view || !box || !keyboard || !view.contains(box)) return;
    view.measureInWindow((_x, top, _width, height) =>
      box.measureInWindow((_boxX, y, _boxWidth, boxHeight) => {
        const bottom = Math.min(top + height, keyboard.screenY);
        const hidden = y + boxHeight + ROOM - bottom;
        if (hidden > 0) scroll.current?.scrollTo({ y: offset.current + Math.min(hidden, y - top) });
      })
    );
  }, []);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', showWholeBox);
    return () => shown.remove();
  }, [showWholeBox]);

  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      {...props}
      ref={scroll}
      onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y;
        onScroll?.(e);
      }}
      scrollEventThrottle={16}
      onContentSizeChange={(width, height) => {
        onContentSizeChange?.(width, height);
        showWholeBox(); // the box grows as you type
      }}
    />
  );
}
