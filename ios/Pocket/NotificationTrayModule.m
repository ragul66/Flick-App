// Exposes NotificationTrayModule.swift to JavaScript as NativeModules.NotificationTray
// (same API as Android's NotificationTrayModule.kt).
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(NotificationTray, NSObject)

RCT_EXTERN_METHOD(clearChats:(NSArray<NSString *> *)tags resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(clearAll:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)

@end
