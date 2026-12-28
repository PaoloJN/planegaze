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
      "Every aircraft we can hear, live, on a map you can flip between a globe and a flat view. Around twelve thousand at a time.",
  },
  {
    title: "Pick an aircraft",
    description:
      "Click any aircraft, or a row in the list on the right, to see its route, altitude, speed, photo and the path it has flown. Star it to keep it in your list.",
  },
  {
    title: "Find what you are looking for",
    description:
      "Search by callsign, registration, type or country. The list has tabs for military aircraft and emergency squawks worldwide.",
  },
  {
    title: "Change what the map shows",
    description:
      "The bar at the bottom has Layers for labels, trails, weather radar and day and night, Filters for which aircraft are drawn, and a switch between map and globe.",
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

  useEffect(() => {
    if (step >= totalSteps && open) {
      const timer = setTimeout(() => {
        setOpen(false);
        localStorage.setItem("planegazeOnboardingComplete", "true");
      }, 200);

      return () => clearTimeout(timer);
    }
  }, [step, totalSteps, open]);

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
