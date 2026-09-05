import { defineStore } from "pinia";
import { ref } from "vue";

export type ProblemSeverity = "error" | "warning" | "info";

export type Problem = {
  path: string;
  name: string;
  line: number;
  col: number;
  severity: ProblemSeverity;
  message: string;
};

export const useProblemsStore = defineStore("problems", () => {
  const problems = ref<Problem[]>([]);
  return { problems };
});
