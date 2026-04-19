import React from "react";
import { Composition, registerRoot } from "remotion";
import { AdV1, type AdV1Props } from "./compositions/AdV1.js";

const defaultProps: AdV1Props = {
  videoSrc: "",
  audioSrc: "",
  musicSrc: undefined,
  ctaLine: "Try it →",
  ctaUrl: "example.com",
  brandColor: "#FF3366",
  captions: [],
  captionStyle: "popping",
  width: 1080,
  height: 1920,
  durationFrames: 600,
  fps: 30,
};

const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="AdV1"
      component={AdV1 as any}
      durationInFrames={600}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={defaultProps}
    />
  </>
);

registerRoot(RemotionRoot);
export default RemotionRoot;
