// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** A neutral room for metal to reflect, for scenes that build it after they are shown. The caller disposes the target. */
import { nativeRoomEnvironment, type NativeRenderer } from "../nativeEnvironment.ts";

export function roomEnvironment(renderer: NativeRenderer) {
  return nativeRoomEnvironment(renderer);
}
