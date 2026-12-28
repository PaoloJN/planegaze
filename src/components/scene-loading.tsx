import React from "react";

export default function SceneLoading() {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center">
      <div className="w-screen h-screen">
        <div className="absolute inset-0 flex items-center justify-center z-50 ">
          <div className="banter-loader">
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
            <div className="banter-loader__box"></div>
          </div>
        </div>
      </div>
    </div>
  );
}
