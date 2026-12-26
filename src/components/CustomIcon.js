import React from 'react';
import Feather from 'react-native-vector-icons/Feather';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Ionicons from 'react-native-vector-icons/Ionicons';

export default function CustomIcon({ name, size = 22, color = '#ffffff', style = null }) {
  if (!name) return null;

  switch (name.toLowerCase()) {
    // Navigation & Actions
    case 'arrow-left':
    case 'arrowback':
      return <Feather name="arrow-left" size={size} color={color} style={style} />;
    case 'arrow-right':
    case 'arrowforward':
      return <Feather name="arrow-right" size={size} color={color} style={style} />;
    case 'arrow-up-right':
      return <Feather name="arrow-up-right" size={size} color={color} style={style} />;
    case 'arrow-down-left':
      return <Feather name="arrow-down-left" size={size} color={color} style={style} />;
    case 'corner-up-left':
    case 'reply':
      return <Feather name="corner-up-left" size={size} color={color} style={style} />;
    case 'corner-up-right':
    case 'forward':
      return <Feather name="corner-up-right" size={size} color={color} style={style} />;
    case 'x':
    case 'close':
      return <Feather name="x" size={size} color={color} style={style} />;
    case 'chevron-right':
      return <Feather name="chevron-right" size={size} color={color} style={style} />;
    case 'chevron-left':
      return <Feather name="chevron-left" size={size} color={color} style={style} />;
    case 'chevron-down':
      return <Feather name="chevron-down" size={size} color={color} style={style} />;
    case 'chevron-up':
      return <Feather name="chevron-up" size={size} color={color} style={style} />;
    case 'more-vertical':
      return <Feather name="more-vertical" size={size} color={color} style={style} />;
    case 'more-horizontal':
      return <Feather name="more-horizontal" size={size} color={color} style={style} />;

    // Communication & Calling
    case 'phone':
    case 'call':
      return <Feather name="phone" size={size} color={color} style={style} />;
    case 'phone-call':
    case 'calls':
      return <Feather name="phone-call" size={size} color={color} style={style} />;
    case 'phone-off':
    case 'call-end':
    case 'hangup':
      return <Feather name="phone-off" size={size} color={color} style={style} />;
    case 'phone-incoming':
      return <Feather name="phone-incoming" size={size} color={color} style={style} />;
    case 'phone-outgoing':
      return <Feather name="phone-outgoing" size={size} color={color} style={style} />;
    case 'phone-missed':
      return <Feather name="phone-missed" size={size} color={color} style={style} />;
    case 'video':
      return <Feather name="video" size={size} color={color} style={style} />;
    case 'video-off':
      return <Feather name="video-off" size={size} color={color} style={style} />;
    case 'mic':
      return <Feather name="mic" size={size} color={color} style={style} />;
    case 'mic-off':
      return <Feather name="mic-off" size={size} color={color} style={style} />;
    case 'volume-2':
    case 'speaker':
    case 'volume-high':
      return <Feather name="volume-2" size={size} color={color} style={style} />;
    case 'volume-1':
    case 'volume-low':
    case 'earpiece':
      return <Feather name="volume-1" size={size} color={color} style={style} />;
    case 'volume-x':
    case 'volume-mute':
      return <Feather name="volume-x" size={size} color={color} style={style} />;

    // Messaging & Chats
    case 'chats':
    case 'chat':
    case 'message-square':
      return <Feather name="message-square" size={size} color={color} style={style} />;
    case 'new-chat':
      return <MaterialIcons name="add-comment" size={size} color={color} style={style} />;
    case 'message-circle':
    case 'quote':
      return <Feather name="message-circle" size={size} color={color} style={style} />;
    case 'send':
      return <Feather name="send" size={size} color={color} style={style} />;
    case 'paperclip':
    case 'attach':
      return <Feather name="paperclip" size={size} color={color} style={style} />;
    case 'smile':
    case 'emoji':
      return <Feather name="smile" size={size} color={color} style={style} />;

    // Status, Media & Content
    case 'play':
      return <Feather name="play" size={size} color={color} style={style} />;
    case 'pause':
      return <Feather name="pause" size={size} color={color} style={style} />;
    case 'camera':
      return <Feather name="camera" size={size} color={color} style={style} />;
    case 'camera-off':
      return <Feather name="camera-off" size={size} color={color} style={style} />;
    case 'image':
    case 'photo':
    case 'gallery':
      return <Feather name="image" size={size} color={color} style={style} />;
    case 'eye':
    case 'views':
      return <Feather name="eye" size={size} color={color} style={style} />;
    case 'eye-off':
      return <Feather name="eye-off" size={size} color={color} style={style} />;
    case 'disc':
    case 'status':
    case 'updates':
      return <Feather name="disc" size={size} color={color} style={style} />;
    case 'trash':
    case 'trash-2':
    case 'delete':
      return <Feather name="trash-2" size={size} color={color} style={style} />;
    case 'plus':
    case 'add':
      return <Feather name="plus" size={size} color={color} style={style} />;
    case 'edit':
    case 'edit-2':
    case 'pencil':
      return <Feather name="edit-2" size={size} color={color} style={style} />;
    case 'edit-3':
      return <Feather name="edit-3" size={size} color={color} style={style} />;

    // System, Security & General
    case 'lock':
      return <Feather name="lock" size={size} color={color} style={style} />;
    case 'unlock':
      return <Feather name="unlock" size={size} color={color} style={style} />;
    case 'shield':
      return <Feather name="shield" size={size} color={color} style={style} />;
    case 'check':
      return <Feather name="check" size={size} color={color} style={style} />;
    case 'check-circle':
      return <Feather name="check-circle" size={size} color={color} style={style} />;
    case 'clock':
      return <Feather name="clock" size={size} color={color} style={style} />;
    case 'bell':
      return <Feather name="bell" size={size} color={color} style={style} />;
    case 'bell-off':
      return <Feather name="bell-off" size={size} color={color} style={style} />;
    case 'search':
      return <Feather name="search" size={size} color={color} style={style} />;
    case 'settings':
      return <Feather name="settings" size={size} color={color} style={style} />;
    case 'user':
      return <Feather name="user" size={size} color={color} style={style} />;
    case 'users':
      return <Feather name="users" size={size} color={color} style={style} />;
    case 'log-out':
      return <Feather name="log-out" size={size} color={color} style={style} />;
    case 'archive':
      return <Feather name="archive" size={size} color={color} style={style} />;
    case 'maximize-2':
      return <Feather name="maximize-2" size={size} color={color} style={style} />;
    case 'minimize-2':
      return <Feather name="minimize-2" size={size} color={color} style={style} />;
    case 'smartphone':
      return <Feather name="smartphone" size={size} color={color} style={style} />;
    case 'headphones':
      return <Feather name="headphones" size={size} color={color} style={style} />;
    case 'monitor':
    case 'laptop':
      return <Feather name="monitor" size={size} color={color} style={style} />;
    case 'refresh-cw':
    case 'sync':
      return <Feather name="refresh-cw" size={size} color={color} style={style} />;
    case 'sparkles':
      return <Ionicons name="sparkles" size={size} color={color} style={style} />;
    case 'calendar':
    case 'meetings':
    case 'meeting':
      return <Feather name="calendar" size={size} color={color} style={style} />;
    case 'map-pin':
    case 'location':
      return <Feather name="map-pin" size={size} color={color} style={style} />;
    case 'link':
    case 'link-2':
      return <Feather name="link-2" size={size} color={color} style={style} />;
    case 'star':
      return <Feather name="star" size={size} color={color} style={style} />;
    case 'star-filled':
      return <MaterialIcons name="star" size={size} color={color} style={style} />;
    case 'pin':
      return <MaterialIcons name="push-pin" size={size} color={color} style={style} />;
    case 'zap':
      return <Feather name="zap" size={size} color={color} style={style} />;
    case 'coffee':
      return <Feather name="coffee" size={size} color={color} style={style} />;
    case 'code':
      return <Feather name="code" size={size} color={color} style={style} />;
    case 'moon':
      return <Feather name="moon" size={size} color={color} style={style} />;
    case 'briefcase':
      return <Feather name="briefcase" size={size} color={color} style={style} />;
    case 'download':
      return <Feather name="download" size={size} color={color} style={style} />;
    case 'upload':
      return <Feather name="upload" size={size} color={color} style={style} />;
    case 'upload-cloud':
    case 'backup':
      return <Feather name="upload-cloud" size={size} color={color} style={style} />;
    case 'download-cloud':
    case 'restore':
      return <Feather name="download-cloud" size={size} color={color} style={style} />;
    case 'file':
    case 'file-text':
      return <Feather name="file-text" size={size} color={color} style={style} />;
    case 'copy':
      return <Feather name="copy" size={size} color={color} style={style} />;
    case 'share':
    case 'share-2':
      return <Feather name="share-2" size={size} color={color} style={style} />;
    case 'info':
      return <Feather name="info" size={size} color={color} style={style} />;
    case 'alert-circle':
      return <Feather name="alert-circle" size={size} color={color} style={style} />;

    default:
      // Try resolving directly in Feather or MaterialIcons
      try {
        return <Feather name={name} size={size} color={color} style={style} />;
      } catch (e) {
        return <MaterialIcons name="circle" size={size} color={color} style={style} />;
      }
  }
}
