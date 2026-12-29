"use client";

import { isLoadingAtom } from "@/state/atoms";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const stepContent = [
  {
    title: "Welcome to Planegaze",
    description:
      "Every aircraft we can hear, live, on a map you can flip between a flat view and a globe. Around ten thousand at a time.",
  },
  {
    title: "Pick an aircraft, then ride along",
    description:
      "Click any aircraft to see its route, height, speed, photo and the path it has flown. Press Cockpit in the bottom bar to see what the pilots see, and Outside to watch it fly over the landscape.",
  },
  {
    title: "See what is around you",
    description:
      "The Overhead tab lists what is flying above you and where in the sky to look. Search any airport for its weather, runways and a live arrivals and departures board.",
  },
  {
    title: "Rewind, and spot the unusual",
    description:
      "Replay plays back the last hour of traffic. The Notable tab lists emergencies, rare aircraft, formations, and flights that are holding or went around instead of landing.",
  },
  {
    title: "Change what the map shows",
    description:
      "Layers has weather radar, winds at cruise height, terrain, airspace and more. Filters narrows which aircraft are drawn. Share copies a link to exactly what you are looking at.",
  },
];

export default function SiteOnboarding() {
  const isLoading = useAtomValue(isLoadingAtom);
  const [step, setStep] = useState(1);
  const [open, setOpen] = useState(false);

  const totalSteps = stepContent.length;

  useEffect(() => {
    const onboardingDone = localStorage.getItem("planegazeOnboardingComplete");

    if (!isLoading && !onboardingDone) {
      const timer = setTimeout(() => {
        setOpen(true);
        setStep(1);
      }, 300);

      return () => clearTimeout(timer);
    }
  }, [isLoading]);

  const handleContinue = () => {
    if (step < totalSteps) {
      setStep(step + 1);
    }
  };

  return (
    <Dialog
      onOpenChange={(isOpen) => {
        setOpen(isOpen);
        if (isOpen) {
          setStep(1);
        }
      }}
      open={open}
    >
      <DialogContent className="gap-0 p-0 [&>button:last-child]:text-white">
        <div className="p-2" />
        <div className="space-y-6 px-6 pt-3 pb-6">
          <DialogHeader>
            <DialogTitle>{stepContent[step - 1].title}</DialogTitle>
            <DialogDescription>
              {stepContent[step - 1].description}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex justify-center space-x-1.5 max-sm:order-1">
              {[...Array(totalSteps)].map((_, index) => (
                <div
                  key={index}
                  className={cn(
                    "bg-primary size-1.5 rounded-full",
                    index + 1 === step ? "bg-primary" : "opacity-20",
                  )}
                />
              ))}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                  localStorage.setItem("planegazeOnboardingComplete", "true");
                }}
              >
                Skip
              </Button>
              {step < totalSteps ? (
                <Button
                  className="group"
                  type="button"
                  onClick={handleContinue}
                >
                  Next
                  <ArrowRightIcon
                    className="-me-1 opacity-60 transition-transform group-hover:translate-x-0.5"
                    size={16}
                    aria-hidden="true"
                  />
                </Button>
              ) : (
                <DialogClose asChild>
                  <Button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      localStorage.setItem("planegazeOnboardingComplete", "true");
                    }}
                  >
                    Okay
                  </Button>
                </DialogClose>
              )}
            </DialogFooter>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
